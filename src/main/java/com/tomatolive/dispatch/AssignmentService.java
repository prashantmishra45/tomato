package com.tomatolive.dispatch;

import com.tomatolive.tracking.TrackingChange;
import org.springframework.context.ApplicationEventPublisher;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import com.tomatolive.location.*;
import com.tomatolive.order.*;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import java.sql.Timestamp;
import java.time.Duration;
import java.util.*;

@Service
public class AssignmentService {
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record Assignment(UUID assignmentId, UUID orderId, UUID riderId, UUID offerId) {}
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record PendingOffer(UUID offerId, UUID orderId) {}

    private final DispatchStore store;
    private final OrderRepository orders;
    private final LocationService locations;
    private final DispatchBonusSettings bonus;
    private final MeterRegistry metrics;

    private final ApplicationEventPublisher events;

    AssignmentService(DispatchStore store, OrderRepository orders, LocationService locations,
                      DispatchBonusSettings bonus, MeterRegistry metrics, ApplicationEventPublisher events) {
        this.events = events;
        this.store = store;
        this.orders = orders;
        this.locations = locations;
        this.bonus = bonus;
        this.metrics = metrics;
    }

    List<PendingOffer> offers(UUID rider) {
        return store.db.query("""
                select id,order_id from dispatch_offers where rider_id=? and status='PENDING'
                and expires_at>clock_timestamp() order by created_at,id
                """, (rs, n) -> new PendingOffer(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)), rider);
    }

    public Optional<Assignment> find(UUID order) {
        return store.db.query("""
                select id,order_id,rider_id,offer_id from assignments where order_id=?
                """, (rs, n) -> new Assignment(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class),
                rs.getObject(3, UUID.class), rs.getObject(4, UUID.class)), order).stream().findFirst();
    }

    @Transactional
    public Assignment accept(UUID rider, UUID offerId) {
        var hint = store.offer(offerId, false)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Offer not found"));
        if (!hint.rider().equals(rider)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Offer access denied");
        var order = orders.lockById(hint.order()).orElseThrow();
        var slots = store.lockRider(rider).orElseThrow(() -> conflict("Rider unavailable"));
        var offer = store.offer(offerId, true).orElseThrow();
        var existing = find(order.id());
        if (existing.isPresent()) {
            if (existing.get().offerId().equals(offerId)) return existing.get();
            throw conflict("Order already assigned");
        }
        if (order.status() != OrderStatus.READY || order.paymentStatus() != PaymentStatus.SUCCEEDED
                || offer.status() != OfferStatus.PENDING || !store.now().isBefore(offer.expiry())) {
            throw conflict("Offer is no longer actionable");
        }
        if (slots.active() >= slots.capacity()) {
            metrics.counter("tomato.dispatch.capacity.rejected").increment();
            throw conflict("Rider at capacity");
        }
        if (bonus.batchingEnabled()) {
            var activeRoutes = store.activeRoutes(rider);
            var candidateRoute = store.orderRoute(order.id()).orElseThrow();
            if (!RouteBatchPolicy.compatible(activeRoutes, candidateRoute, bonus)) {
                metrics.counter("tomato.dispatch.batch.rejected").increment();
                throw conflict("Order is not route-compatible with active batch");
            }
        }
        if (locations.getCurrentLocation(rider).filter(LocationSnapshot::online).isEmpty()) throw conflict("Rider offline");
        var acceptance = store.db.query("""
                with decision as materialized (select clock_timestamp() as accepted_at)
                update dispatch_offers as offer
                set status='ACCEPTED', accepted_at=decision.accepted_at
                from decision
                where offer.id=? and offer.status='PENDING' and decision.accepted_at < offer.expires_at
                returning offer.created_at, offer.accepted_at
                """, (rs, n) -> new AcceptedTimes(rs.getTimestamp(1), rs.getTimestamp(2)), offerId)
                .stream().findFirst().orElseThrow(() -> conflict("Offer expired"));
        var at = acceptance.acceptedAt();
        var assignment = new Assignment(UUID.randomUUID(), order.id(), rider, offerId);
        store.db.update("""
                insert into assignments(id,order_id,rider_id,offer_id,assigned_at) values (?,?,?,?,?)
                """, assignment.assignmentId(), order.id(), rider, offerId, at);
        if (store.db.update("""
                update riders set active_assignments=active_assignments+1 where id=? and active_assignments<capacity
                """, rider) != 1) throw conflict("Rider at capacity");
        store.state(order.id(), "ASSIGNED", null);
        events.publishEvent(TrackingChange.order(order.id()));
        metrics.counter("tomato.dispatch.assignment.accepted").increment();
        metrics.timer("tomato.dispatch.acceptance.latency").record(Duration.between(acceptance.createdAt().toInstant(), at.toInstant()));
        return assignment;
    }

    private record AcceptedTimes(Timestamp createdAt, Timestamp acceptedAt) {}

    @Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
    public void release(Assignment assignment) {
        // Caller holds the order lock from the lifecycle transition.
        store.lockRider(assignment.riderId()).orElseThrow();
        if (store.db.update("""
                update assignments set released_at=clock_timestamp() where id=? and released_at is null
                """, assignment.assignmentId()) != 1) throw conflict("Assignment already released");
        if (store.db.update("""
                update riders set active_assignments=active_assignments-1 where id=? and active_assignments>0
                """, assignment.riderId()) != 1) throw new IllegalStateException("Assignment capacity mismatch");
    }

    private ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT, reason);
    }
}
