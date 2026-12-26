package com.tomatolive.order;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import com.tomatolive.common.Digests;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;

public final class OrderDtos {
    private OrderDtos() {}

    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record Create(@NotNull UUID restaurantId,
                         @NotNull @DecimalMin("-90") @DecimalMax("90") BigDecimal deliveryLat,
                         @NotNull @DecimalMin("-180") @DecimalMax("180") BigDecimal deliveryLng,
                         @NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal total) {
        String fingerprint() {
            String canonical = String.join("|", restaurantId.toString(), deliveryLat.stripTrailingZeros().toString(),
                    deliveryLng.stripTrailingZeros().toString(), total.setScale(2).toPlainString());
            return Digests.sha256(canonical.getBytes(StandardCharsets.UTF_8));
        }
    }

    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    public record View(UUID id, OrderStatus status, BigDecimal total, PaymentStatus paymentStatus,
                       UUID customerId, UUID restaurantId, double deliveryLat, double deliveryLng,
                       Instant createdAt, Instant updatedAt, UUID riderId) {
        static View of(Order order, UUID riderId) {
            return new View(order.id(), order.status(), order.total(), order.paymentStatus(),
                    order.customerId(), order.restaurantId(), order.deliveryLat(), order.deliveryLng(),
                    order.createdAt(), order.updatedAt(), riderId);
        }
    }

    public record Change(@NotNull OrderStatus status) {}

    record Creation(View order, boolean created) {}
}
