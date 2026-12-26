package com.tomatolive.tracking;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import com.tomatolive.order.*;
import java.time.Instant;
import java.util.UUID;

@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public record TrackingSnapshot(UUID orderId, OrderStatus status, PaymentStatus paymentStatus,
        UUID riderId, EtaService.Point riderLocation, Boolean riderOnline, Instant riderLastSeen,
        Long etaSeconds, Long etaMinutes, Instant etaUpdatedAt, Instant trackingUpdatedAt,
        String dispatchState, Instant statusSince, Double remainingDistanceKm) {
    public TrackingSnapshot(UUID orderId, OrderStatus status, PaymentStatus paymentStatus, UUID riderId,
            EtaService.Point riderLocation, Boolean riderOnline, Instant riderLastSeen, Long etaSeconds,
            Long etaMinutes, Instant etaUpdatedAt, Instant trackingUpdatedAt, String dispatchState, Instant statusSince) {
        this(orderId, status, paymentStatus, riderId, riderLocation, riderOnline, riderLastSeen, etaSeconds,
                etaMinutes, etaUpdatedAt, trackingUpdatedAt, dispatchState, statusSince, null);
    }
    public boolean terminal() { return status == OrderStatus.DELIVERED || status == OrderStatus.CANCELLED; }
}
