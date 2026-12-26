package com.tomatolive.tracking;

import io.micrometer.core.instrument.MeterRegistry;
import jakarta.annotation.PreDestroy;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.*;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.listener.*;
import org.springframework.transaction.event.TransactionalEventListener;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.*;

@Configuration
@ConditionalOnProperty(name = "tomato.tracking.enabled", havingValue = "true")
class TrackingNotifications {
    static final String ORDERS = "tomato:tracking:orders";
    static final String RIDERS = "tomato:tracking:riders";
    private final StringRedisTemplate redis;
    private final MeterRegistry metrics;
    private final ThreadPoolExecutor io = new ThreadPoolExecutor(2, 2, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(128), Thread.ofPlatform().name("tracking-pubsub-",0).factory());
    private final ThreadPoolExecutor signals = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(256), Thread.ofPlatform().name("tracking-signals-",0).factory(),
            new ThreadPoolExecutor.DiscardPolicy());

    TrackingNotifications(StringRedisTemplate redis, MeterRegistry metrics) {
        this.redis = redis;
        this.metrics = metrics;
        metrics.gauge("tomato.tracking.publisher.queue", io, executor -> executor.getQueue().size());
        metrics.gauge("tomato.tracking.signals.queue", signals, executor -> executor.getQueue().size());
    }

    @TransactionalEventListener(fallbackExecution = true)
    public void publish(TrackingChange change) {
        try {
            io.execute(() -> {
                try { redis.convertAndSend(change.rider() ? RIDERS : ORDERS, change.id().toString()); }
                catch (RuntimeException ex) { metrics.counter("tomato.tracking.notification.failed").increment(); }
            });
        } catch (RejectedExecutionException ex) {
            metrics.counter("tomato.tracking.notification.dropped").increment();
        }
    }

    @Bean
    RedisMessageListenerContainer trackingSubscriber(RedisConnectionFactory factory, TrackingStreams streams) {
        var container = new RedisMessageListenerContainer();
        container.setConnectionFactory(factory);
        container.setTaskExecutor(signals);
        container.addMessageListener((message, pattern) -> {
            try {
                var id = UUID.fromString(new String(message.getBody(), StandardCharsets.UTF_8));
                streams.invalidate(new TrackingChange(id, RIDERS.equals(new String(message.getChannel(), StandardCharsets.UTF_8))));
            } catch (IllegalArgumentException ignored) {
                // Channels carry UUID invalidations only.
            }
        }, java.util.List.of(new ChannelTopic(ORDERS), new ChannelTopic(RIDERS)));
        return container;
    }

    @PreDestroy
    void stopExecutors() { io.shutdownNow(); signals.shutdownNow(); }
}
