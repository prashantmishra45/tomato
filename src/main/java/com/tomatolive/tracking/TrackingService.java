package com.tomatolive.tracking;

import com.tomatolive.location.*;
import com.tomatolive.order.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import java.time.*;
import java.util.UUID;

@Service
public class TrackingService {
    private record Facts(UUID customer, OrderStatus status, PaymentStatus payment, UUID rider,
                         EtaService.Point pickup, EtaService.Point destination, String dispatch, Instant since) {}
    private final JdbcTemplate db;
    private final LocationService locations;
    private final EtaService eta;
    private final Clock clock;

    public TrackingService(JdbcTemplate db, LocationService locations, EtaService eta, Clock clock) {
        this.db = db;
        this.locations = locations;
        this.eta = eta;
        this.clock = clock;
    }

    public TrackingSnapshot current(UUID customer, UUID orderId) {
        var facts = db.query("""
                select o.customer_id,o.status,o.payment_status,a.rider_id,o.pickup_lat,o.pickup_lng,
                       o.delivery_lat,o.delivery_lng,coalesce(h.occurred_at,o.created_at),
                       case when j.state='OFFERED' and not exists (
                           select 1 from dispatch_offers f where f.order_id=o.id and f.status='PENDING'
                           and f.expires_at>statement_timestamp()) then 'WAITING' else j.state end
                from orders o left join assignments a on a.order_id=o.id
                left join dispatch_jobs j on j.order_id=o.id
                left join order_status_history h on h.order_id=o.id and h.new_status=o.status
                where o.id=?
                """, (rs, row) -> new Facts(rs.getObject(1, UUID.class), OrderStatus.valueOf(rs.getString(2)),
                PaymentStatus.valueOf(rs.getString(3)), rs.getObject(4, UUID.class),
                new EtaService.Point(rs.getDouble(5), rs.getDouble(6)),
                new EtaService.Point(rs.getDouble(7), rs.getDouble(8)), rs.getString(10),
                rs.getTimestamp(9).toInstant()), orderId).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found"));
        if (!facts.customer().equals(customer)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Order access denied");

        LocationSnapshot live = null;
        Boolean online = null;
        if (facts.rider() != null && facts.status() != OrderStatus.DELIVERED && facts.status() != OrderStatus.CANCELLED) {
            try {
                live = locations.getCurrentLocation(facts.rider()).orElse(null);
                online = live != null && live.online();
            } catch (ResponseStatusException ex) {
                if (ex.getStatusCode() != HttpStatus.SERVICE_UNAVAILABLE) throw ex;
            }
        }
        var point = Boolean.TRUE.equals(online) ? new EtaService.Point(live.lat(), live.lng()) : null;
        Double remainingKm = eta.remainingDistanceKm(facts.status(), point, facts.pickup(), facts.destination());
        Long seconds = eta.secondsForDistance(facts.status(), remainingKm);
        Instant now = clock.instant();
        Instant seen = live == null ? null : live.lastSeen();
        Instant etaUpdated = seconds == null ? null : seen.isAfter(facts.since()) ? seen : facts.since();
        return new TrackingSnapshot(orderId, facts.status(), facts.payment(), facts.rider(), point, online,
                seen, seconds, seconds == null ? null : (seconds + 59) / 60, etaUpdated, now, facts.dispatch(), facts.since(), remainingKm);
    }
}
