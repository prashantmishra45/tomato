package com.tomatolive.tracking;

import io.micrometer.core.instrument.MeterRegistry;
import jakarta.annotation.PreDestroy;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import java.io.IOException;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

@Service
class TrackingStreams {
    private final TrackingService tracking;
    private final TrackingSettings settings;
    private final Clock clock;
    private final MeterRegistry metrics;
    private final Set<Subscription> active = new HashSet<>();
    private final Map<UUID, Integer> customers = new HashMap<>();
    private final Map<UUID, Set<Subscription>> orders = new HashMap<>();
    private final Map<UUID, Set<Subscription>> riders = new HashMap<>();
    private final ThreadPoolExecutor delivery = new ThreadPoolExecutor(8, 8, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(256), Thread.ofPlatform().name("tracking-delivery-", 0).factory());
    private boolean stopped;

    TrackingStreams(TrackingService tracking, TrackingSettings settings, Clock clock, MeterRegistry metrics) {
        this.tracking = tracking;
        this.settings = settings;
        this.clock = clock;
        this.metrics = metrics;
        metrics.gauge("tomato.tracking.connections", this, TrackingStreams::size);
    }

    SseEmitter open(UUID customer, UUID order, Instant expires) {
        if (!settings.enabled()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        var initial = tracking.current(customer, order);
        var now = clock.instant();
        long millis = Math.min(settings.timeoutSeconds() * 1000L, Duration.between(now, expires).toMillis());
        if (millis <= 0) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        var emitter = new SseEmitter(millis);
        var sub = new Subscription(emitter, customer, initial, now.plusMillis(millis));
        emitter.onCompletion(() -> remove(sub));
        emitter.onError(ex -> remove(sub));
        emitter.onTimeout(() -> remove(sub));
        try {
            // Before Spring initializes the emitter this single frame is buffered, with no socket write.
            emitter.send(SseEmitter.event().name("snapshot").data(initial));
        } catch (IOException ex) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Tracking stream unavailable");
        }
        if (initial.terminal()) {
            emitter.complete();
            return emitter;
        }
        register(sub);
        return emitter;
    }

    private synchronized int size() { return active.size(); }

    private synchronized void register(Subscription sub) {
        if (stopped || active.size() >= settings.maxConnections()
                || customers.getOrDefault(sub.customer, 0) >= settings.perCustomer()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Tracking connection limit reached");
        }
        active.add(sub);
        customers.merge(sub.customer, 1, Integer::sum);
        index(orders, sub.snapshot.orderId(), sub);
        index(riders, sub.snapshot.riderId(), sub);
    }

    private synchronized void remove(Subscription sub) {
        if (!active.remove(sub)) return;
        customers.computeIfPresent(sub.customer, (id, count) -> count == 1 ? null : count - 1);
        unindex(orders, sub.snapshot.orderId(), sub);
        unindex(riders, sub.snapshot.riderId(), sub);
    }

    private static void index(Map<UUID, Set<Subscription>> map, UUID key, Subscription sub) {
        if (key != null) map.computeIfAbsent(key, id -> new HashSet<>()).add(sub);
    }

    private static void unindex(Map<UUID, Set<Subscription>> map, UUID key, Subscription sub) {
        if (key != null) map.computeIfPresent(key, (id, set) -> {
            set.remove(sub);
            return set.isEmpty() ? null : set;
        });
    }

    void invalidate(TrackingChange change) {
        List<Subscription> targets;
        synchronized (this) {
            var index = change.rider() ? riders : orders;
            targets = List.copyOf(index.getOrDefault(change.id(), Set.of()));
        }
        for (var sub : targets) submit(sub, true);
    }

    @Scheduled(fixedDelay = 1000)
    void reconcile() {
        List<Subscription> targets;
        synchronized (this) { targets = List.copyOf(active); }
        Instant now = clock.instant();
        for (var sub : targets) {
            if (!now.isBefore(sub.deadline)) {
                remove(sub);
                // MVC enforces the same deadline independently, even if a send is blocked.
                continue;
            }
            boolean refresh = !now.isBefore(sub.reconciled.plusSeconds(settings.reconcileSeconds()));
            if (refresh || !now.isBefore(sub.sent.plusSeconds(settings.heartbeatSeconds()))) submit(sub, refresh);
        }
    }

    private void submit(Subscription sub, boolean refresh) {
        if (refresh) sub.refresh.set(true);
        if (!sub.busy.compareAndSet(false, true)) return;
        try {
            delivery.execute(() -> {
                try { update(sub); }
                catch (IOException | RuntimeException ex) { remove(sub); sub.emitter.complete(); }
                finally { sub.busy.set(false); }
            });
        } catch (RejectedExecutionException ex) {
            sub.busy.set(false);
            metrics.counter("tomato.tracking.delivery.rejected").increment();
        }
    }

    private void update(Subscription sub) throws IOException {
        if (!clock.instant().isBefore(sub.deadline)) return;
        if (sub.refresh.getAndSet(false)) {
            var old = sub.snapshot;
            var current = metrics.timer("tomato.tracking.refresh").record(
                    () -> tracking.current(sub.customer, old.orderId()));
            sub.reconciled = clock.instant();
            if (!sub.reconciled.isBefore(sub.deadline)) return;
            synchronized (this) {
                if (!active.contains(sub)) return;
                if (!Objects.equals(old.riderId(), current.riderId())) {
                    unindex(riders, old.riderId(), sub);
                    index(riders, current.riderId(), sub);
                }
                sub.snapshot = current;
            }
            var compared = new TrackingSnapshot(current.orderId(), current.status(), current.paymentStatus(),
                    current.riderId(), current.riderLocation(), current.riderOnline(), current.riderLastSeen(),
                    current.etaSeconds(), current.etaMinutes(), current.etaUpdatedAt(), old.trackingUpdatedAt(),
                    current.dispatchState(), current.statusSince());
            if (!compared.equals(old)) {
                sub.emitter.send(SseEmitter.event().name(current.terminal() ? "terminal" : "update").data(current));
                sub.sent = clock.instant();
                if (current.terminal()) { remove(sub); sub.emitter.complete(); }
                return;
            }
        }
        if (!clock.instant().isBefore(sub.sent.plusSeconds(settings.heartbeatSeconds()))) {
            sub.emitter.send(SseEmitter.event().comment("keep-alive"));
            sub.sent = clock.instant();
        }
    }

    @PreDestroy
    void close() {
        List<Subscription> targets;
        synchronized (this) {
            stopped = true;
            targets = List.copyOf(active);
        }
        delivery.shutdownNow();
        for (var sub : targets) { remove(sub); sub.emitter.complete(); }
    }

    private static final class Subscription {
        final SseEmitter emitter;
        final UUID customer;
        final Instant deadline;
        final AtomicBoolean busy = new AtomicBoolean();
        final AtomicBoolean refresh = new AtomicBoolean();
        volatile TrackingSnapshot snapshot;
        volatile Instant sent;
        volatile Instant reconciled;

        Subscription(SseEmitter emitter, UUID customer, TrackingSnapshot snapshot, Instant deadline) {
            this.emitter = emitter;
            this.customer = customer;
            this.deadline = deadline;
            this.snapshot = snapshot;
            this.sent = this.reconciled = snapshot.trackingUpdatedAt();
        }
    }
}
