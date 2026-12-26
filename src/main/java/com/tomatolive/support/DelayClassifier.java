package com.tomatolive.support;

import com.tomatolive.tracking.TrackingSnapshot;
import com.tomatolive.order.PaymentStatus;
import org.springframework.stereotype.Component;
import org.springframework.beans.factory.annotation.Value;
import java.time.Duration;

@Component
public class DelayClassifier {
    public enum Category {
        AWAITING_PAYMENT, AWAITING_RESTAURANT_ACCEPTANCE, FOOD_PREPARATION, AWAITING_RIDER,
        RIDER_OFFER_PENDING, RIDER_EN_ROUTE_TO_PICKUP, RIDER_OFFLINE, DELIVERY_IN_PROGRESS,
        DISPATCH_FAILURE, DELIVERED, CANCELLED, UNKNOWN
    }

    public record Assessment(Category category, boolean stageOverdue) {}

    private final int preparationMinutes;
    private final int dispatchMinutes;
    private final int deliveryMinutes;

    public DelayClassifier(@Value("${tomato.support.preparation-minutes}") int preparationMinutes,
            @Value("${tomato.support.dispatch-minutes}") int dispatchMinutes,
            @Value("${tomato.support.delivery-minutes}") int deliveryMinutes) {
        this.preparationMinutes = bounded(preparationMinutes);
        this.dispatchMinutes = bounded(dispatchMinutes);
        this.deliveryMinutes = bounded(deliveryMinutes);
    }

    private static int bounded(int minutes) {
        if (minutes < 1 || minutes > 1440) throw new IllegalArgumentException("Support threshold must be 1–1440 minutes");
        return minutes;
    }

    public Assessment classify(TrackingSnapshot snapshot) {
        var category = switch (snapshot.status()) {
            case PLACED -> snapshot.paymentStatus() == PaymentStatus.SUCCEEDED
                    ? Category.AWAITING_RESTAURANT_ACCEPTANCE : Category.AWAITING_PAYMENT;
            case ACCEPTED -> Category.FOOD_PREPARATION;
            case READY -> {
                if (snapshot.riderId() != null) yield rider(snapshot, Category.RIDER_EN_ROUTE_TO_PICKUP);
                yield switch (snapshot.dispatchState() == null ? "" : snapshot.dispatchState()) {
                    case "OFFERED" -> Category.RIDER_OFFER_PENDING;
                    case "WAITING" -> Category.AWAITING_RIDER;
                    case "FAILED" -> Category.DISPATCH_FAILURE;
                    default -> Category.UNKNOWN;
                };
            }
            case PICKED_UP -> rider(snapshot, Category.DELIVERY_IN_PROGRESS);
            case DELIVERED -> Category.DELIVERED;
            case CANCELLED -> Category.CANCELLED;
        };
        // Operational heuristics for the lifecycle stage. These are separate from any delivery promise.
        int minutes = switch (snapshot.status()) {
            case ACCEPTED -> preparationMinutes;
            case READY -> dispatchMinutes;
            case PICKED_UP -> deliveryMinutes;
            default -> 0;
        };
        return new Assessment(category, minutes > 0 && Duration.between(snapshot.statusSince(),
                snapshot.trackingUpdatedAt()).compareTo(Duration.ofMinutes(minutes)) >= 0);
    }

    private Category rider(TrackingSnapshot snapshot, Category stage) {
        if (snapshot.riderOnline() == null) return Category.UNKNOWN;
        return snapshot.riderOnline() ? stage : Category.RIDER_OFFLINE;
    }
}
