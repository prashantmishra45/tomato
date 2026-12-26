package com.tomatolive.dispatch;

import com.tomatolive.location.*;
import com.tomatolive.order.*;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;

@Service
class DispatchProcessor {
    private final DispatchStore store;
    private final OrderRepository orders;
    private final RiderDiscovery discovery;
    private final LocationService locations;
    private final DispatchSettings settings;
    private final TransactionTemplate tx;
    private final MeterRegistry metrics;

    DispatchProcessor(DispatchStore store, OrderRepository orders, RiderDiscovery discovery, LocationService locations,
                      DispatchSettings settings, TransactionTemplate tx, MeterRegistry metrics) {
        this.store = store;
        this.orders = orders;
        this.discovery = discovery;
        this.locations = locations;
        this.settings = settings;
        this.tx = tx;
        this.metrics = metrics;
    }

    void process(UUID orderId) {
        var due = store.due(orderId);
        if (due.isEmpty()) return;
        var job = due.get();
        var order = orders.findById(orderId).orElseThrow();
        List<RiderCandidate> candidates;
        try {
            candidates = discovery.ranked(order.pickupLat(), order.pickupLng());
        } catch (IllegalArgumentException ex) {
            finish(job, "PICKUP_OUTSIDE_GEO", true);
            return;
        } catch (ResponseStatusException ex) {
            finish(job, "LOCATION_UNAVAILABLE", false);
            return;
        }
        var attempted = new HashSet<>(store.attempted(job));
        for (RiderCandidate candidate : candidates) {
            if (attempted.contains(candidate.riderId())) continue;
            try {
                if (Boolean.TRUE.equals(tx.execute(status -> issue(job, candidate.riderId())))) return;
            } catch (ResponseStatusException ex) {
                finish(job, "LOCATION_UNAVAILABLE", false);
                return;
            }
        }
        finish(job, "AWAITING_RIDER", false);
    }

    // A separate transaction per candidate avoids holding multiple rider locks while searching.
    private boolean issue(DispatchStore.Job job, UUID rider) {
        var order = orders.lockById(job.order()).orElseThrow();
        if (!current(job) || order.status() != OrderStatus.READY) return true;
        var slots = store.lockRider(rider);
        if (slots.isEmpty()) return false;
        var point = locations.getCurrentLocation(rider);
        if (point.isEmpty() || !point.get().online()
                || !discovery.withinSearchRadius(order.pickupLat(), order.pickupLng(), point.get())) return false;
        var now = store.now();
        if (slots.get().active() + store.pending(rider, now) >= slots.get().capacity()) {
            metrics.counter("tomato.dispatch.capacity.rejected").increment();
            return false;
        }
        store.issue(job, rider, now, settings.offerSeconds());
        return true;
    }

    private boolean current(DispatchStore.Job job) {
        return store.due(job.order()).filter(job::equals).isPresent();
    }

    private void finish(DispatchStore.Job job, String reason, boolean permanent) {
        tx.executeWithoutResult(status -> {
            var order = orders.lockById(job.order()).orElseThrow();
            if (!current(job)) return;
            if (permanent || order.status() != OrderStatus.READY) store.state(job.order(), "FAILED", reason);
            else store.retry(job.order(), settings.retrySeconds(), reason.equals("AWAITING_RIDER"), reason);
        });
        metrics.counter("tomato.dispatch.outcome", "reason", reason).increment();
    }

    void expire(UUID id) {
        var hint = store.offer(id, false).orElseThrow();
        Boolean expired = tx.execute(status -> {
            orders.lockById(hint.order()).orElseThrow();
            store.lockRider(hint.rider());
            var offer = store.offer(id, true).orElseThrow();
            if (offer.status() != OfferStatus.PENDING || store.now().isBefore(offer.expiry())) return false;
            store.db.update("update dispatch_offers set status='EXPIRED' where id=?", id);
            store.retry(offer.order(), 0, false, "OFFER_EXPIRED");
            return true;
        });
        if (Boolean.TRUE.equals(expired)) metrics.counter("tomato.dispatch.offer.expired").increment();
    }
}
