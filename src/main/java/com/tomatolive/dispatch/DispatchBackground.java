package com.tomatolive.dispatch;

import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.*;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;
import java.util.*;
import java.util.concurrent.*;

@Component
class DispatchBackground implements SmartLifecycle {
    private static final Logger LOG = LoggerFactory.getLogger(DispatchBackground.class);
    private final DispatchSettings settings;
    private final DispatchRelay relay;
    private final DispatchProcessor processor;
    private final DispatchStore store;
    private final DispatchQueue queue;
    private final MeterRegistry metrics;
    private ScheduledExecutorService executor;
    private volatile boolean running;

    DispatchBackground(DispatchSettings settings, DispatchRelay relay, DispatchProcessor processor,
                       DispatchStore store, DispatchQueue queue, MeterRegistry metrics) {
        this.settings = settings;
        this.relay = relay;
        this.processor = processor;
        this.store = store;
        this.queue = queue;
        this.metrics = metrics;
    }

    @Override public boolean isAutoStartup() { return settings.enabled(); }
    @Override public boolean isRunning() { return running; }

    @Override
    public void start() {
        if (running) return;
        executor = Executors.newScheduledThreadPool(settings.workers() + 2,
                Thread.ofPlatform().name("dispatch-", 0).factory());
        running = true;
        executor.scheduleWithFixedDelay(() -> guarded("relay", this::publish), 0, settings.pollMillis(),
                TimeUnit.MILLISECONDS);
        executor.scheduleWithFixedDelay(() -> guarded("expiry", this::expire), 0, settings.expirySeconds(),
                TimeUnit.SECONDS);
        for (int i = 0; i < settings.workers(); i++) {
            var worker = new Consumer();
            executor.scheduleWithFixedDelay(() -> guarded("consumer", worker::poll), 0, settings.pollMillis(),
                    TimeUnit.MILLISECONDS);
        }
    }

    private void publish() {
        for (int i = 0; i < settings.batch() && running; i++) {
            boolean published = relay.publishOne();
            boolean recovered = relay.recoverOne();
            if (!published && !recovered) break;
        }
    }

    private void expire() {
        for (var id : store.expired(settings.batch())) {
            if (!running) break;
            guarded("expire_offer", () -> processor.expire(id));
        }
    }

    private void guarded(String stage, Runnable task) {
        try {
            task.run();
        } catch (RuntimeException ex) {
            metrics.counter("tomato.dispatch.failure", "stage", stage).increment();
            LOG.warn("Dispatch operation failed stage={} exception={}", stage, ex.getClass().getSimpleName());
        }
    }

    @Override
    public void stop() {
        running = false;
        if (executor == null) return;
        executor.shutdown();
        try {
            if (!executor.awaitTermination(8, TimeUnit.SECONDS)) executor.shutdownNow();
        } catch (InterruptedException ex) {
            executor.shutdownNow();
            Thread.currentThread().interrupt();
        }
    }

    private class Consumer {
        private final String name = UUID.randomUUID().toString();
        private String cursor = "0-0";

        void poll() {
            var messages = queue.read(name, cursor, settings);
            cursor = messages.getFirst().toString();
            for (int i = 1; i < messages.size() && running; i++) {
                var message = (List<?>) messages.get(i);
                guarded("message", () -> handle(message));
            }
        }

        private void handle(List<?> message) {
            var fields = (List<?>) message.get(1);
            var values = new HashMap<String, String>();
            for (int i = 0; i < fields.size(); i += 2) values.put(fields.get(i).toString(), fields.get(i+1).toString());
            UUID order;
            try {
                order = UUID.fromString(values.getOrDefault("order_id", ""));
                if (!"ORDER_READY".equals(values.get("event_type"))) throw new IllegalArgumentException();
            } catch (IllegalArgumentException ex) {
                metrics.counter("tomato.dispatch.message.invalid").increment();
                queue.ack(message.getFirst().toString());
                return;
            }
            processor.process(order);
            queue.ack(message.getFirst().toString());
        }
    }
}
