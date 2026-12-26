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
    private final DispatchBonusSettings bonus;
    private final LocationSettings locationSettings;
    private final TransactionTemplate tx;
    private final MeterRegistry metrics;

    DispatchProcessor(DispatchStore store, OrderRepository orders, RiderDiscovery discovery, LocationService locations,
                      DispatchSettings settings, DispatchBonusSettings bonus, LocationSettings locationSettings,
                      TransactionTemplate tx, MeterRegistry metrics) {
        this.store = store;
        this.orders = orders;
        this.discovery = discovery;
        this.locations = locations;
        this.settings = settings;
        this.bonus = bonus;
        this.locationSettings = locationSettings;
        this.tx = tx;
        this.metrics = metrics;
    }

    void process(UUID orderId) {
        var due = store.due(orderId);
        if (due.isEmpty()) return;
        var job = due.get();
        var order = orders.findById(orderId).orElseThrow();
        if (Math.abs(order.pickupLat()) > 85.05112878) {
            finish(job, "PICKUP_OUTSIDE_GEO", true);
            return;
        }
        List<RiderCandidate> candidates;
        try {
            candidates = discovery.ranked(order.pickupLat(), order.pickupLng());
        } catch (ResponseStatusException ex) {
            finish(job, "LOCATION_UNAVAILABLE", false);
            return;
        }
        var attempted = new HashSet<>(store.attempted(job));
        var pendingByRider = store.pendingCounts(candidates.stream().map(RiderCandidate::riderId).toList());
        if (bonus.surgeEnabled() && !candidates.isEmpty()) {
            int demand = store.waitingDemandNear(order.pickupLat(), order.pickupLng(), locationSettings.searchRadiusKm());
            int availableSupply = (int) candidates.stream()
                    .filter(c -> !attempted.contains(c.riderId()))
                    .filter(c -> c.activeAssignments() + pendingByRider.getOrDefault(c.riderId(), 0) < c.capacity())
                    .count();
            var surge = SurgePolicy.evaluate(demand, availableSupply,
                    bonus.surgeRatioThreshold(), bonus.surgeMaxMultiplier());
            if (surge.active()) {
                metrics.counter("tomato.dispatch.surge.active").increment();
                metrics.summary("tomato.dispatch.surge.multiplier").record(surge.multiplier());
                candidates = SurgePolicy.rank(candidates, pendingByRider, surge, bonus.surgeCapacityWeightKm());
            }
        }
        int filtered = 0;
        for (RiderCandidate candidate : candidates) {
            if (attempted.contains(candidate.riderId())) continue;
            if (candidate.activeAssignments() + pendingByRider.getOrDefault(candidate.riderId(), 0) >= candidate.capacity()) {
                filtered++;
                continue;
            }
            try {
                var result = tx.execute(status -> issue(job, candidate.riderId()));
                if (result == Issue.CREATED) {
                    if (filtered > 0) metrics.counter("tomato.dispatch.pending.filtered").increment(filtered);
                    metrics.counter("tomato.dispatch.offer.created").increment();
                }
                if (result != Issue.TRY_NEXT) return;
            } catch (ResponseStatusException ex) {
                finish(job, "LOCATION_UNAVAILABLE", false);
                return;
            }
        }
        if (filtered > 0) metrics.counter("tomato.dispatch.pending.filtered").increment(filtered);
        finish(job, "AWAITING_RIDER", false);
    }

    // A separate transaction per candidate avoids holding multiple rider locks while searching.
    private enum Issue { CREATED, DONE, TRY_NEXT }

    private Issue issue(DispatchStore.Job job, UUID rider) {
        var order = orders.lockById(job.order()).orElseThrow();
        if (!current(job) || order.status() != OrderStatus.READY) return Issue.DONE;
        if (store.alreadyOffered(job, rider)) return Issue.TRY_NEXT;
        var slots = store.lockRider(rider);
        if (slots.isEmpty()) return Issue.TRY_NEXT;
        var point = locations.getCurrentLocation(rider);
        if (point.isEmpty() || !point.get().online()
                || !discovery.withinSearchRadius(order.pickupLat(), order.pickupLng(), point.get())) return Issue.TRY_NEXT;
        var now = store.now();
        if (slots.get().active() + store.pending(rider, now) >= slots.get().capacity()) {
            metrics.counter("tomato.dispatch.capacity.rejected").increment();
            return Issue.TRY_NEXT;
        }
        if (bonus.batchingEnabled()) {
            // Check both active assignments and unexpired pending reservations under the rider row lock.
            var reservedRoutes = store.reservedRoutes(rider, job.order(), now);
            var candidateRoute = store.orderRoute(job.order()).orElseThrow();
            if (!RouteBatchPolicy.compatible(reservedRoutes, candidateRoute, bonus)) {
                metrics.counter("tomato.dispatch.batch.rejected").increment();
                return Issue.TRY_NEXT;
            }
        }
        store.issue(job, rider, now, settings.offerSeconds());
        return Issue.CREATED;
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
