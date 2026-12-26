package com.tomatolive.support;

import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import com.tomatolive.ai.AiProvider;
import com.tomatolive.order.OrderStatus;
import com.tomatolive.tracking.*;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Service;
import java.util.*;
import java.time.Instant;
import java.util.concurrent.TimeUnit;

@Service
class SupportService {
    @JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
    record Answer(UUID orderId, String answer, DelayClassifier.Category delayCategory,
                  boolean stageOverdue, Long etaSeconds, OrderStatus status, EtaService.Point riderLocation,
                  Boolean riderOnline, Instant riderLastSeen, Double remainingDistanceKm, Instant factsAsOf) {}

    private final TrackingService tracking;
    private final DelayClassifier delays;
    private final AiProvider provider;
    private final MeterRegistry metrics;

    SupportService(TrackingService tracking, DelayClassifier delays, AiProvider provider, MeterRegistry metrics) {
        this.tracking = tracking;
        this.delays = delays;
        this.provider = provider;
        this.metrics = metrics;
    }

    Answer ask(UUID customer, UUID order, String question) {
        long start = System.nanoTime();
        try {
            return answer(customer, order, question);
        } finally {
            metrics.timer("tomato.support.latency").record(System.nanoTime() - start, TimeUnit.NANOSECONDS);
        }
    }

    private Answer answer(UUID customer, UUID order, String question) {
        // Scope resolution and owner authorization must succeed before the provider receives anything.
        var facts = tracking.current(customer, order);
        var delay = delays.classify(facts);
        var choice = provider.select(question, (name, args) -> {
            // Tools accept only {}. Identity and order come from this request's authorized snapshot.
            if (args == null || !args.isObject() || !args.isEmpty()) throw new IllegalArgumentException("Invalid tool arguments");
            return switch (name) {
                case "get_order_status" -> Map.of("status", facts.status(), "payment_status", facts.paymentStatus());
                case "get_order_tracking" -> Map.of("status", facts.status(), "assigned", facts.riderId() != null,
                        "live_location_available", facts.riderLocation() != null);
                case "get_delivery_eta" -> Collections.singletonMap("eta_seconds", facts.etaSeconds());
                case "get_delay_reason" -> Map.of("category", delay.category(), "stage_overdue", delay.stageOverdue());
                default -> throw new IllegalArgumentException("Unknown tool");
            };
        });
        metrics.counter("tomato.ai.answer", "provider", choice.mode().name()).increment();
        var latest = provider.mayWaitForNetwork() ? tracking.current(customer, order) : facts;
        var assessment = latest == facts ? delay : delays.classify(latest);
        return new Answer(order, render(latest, assessment, choice.focus()), assessment.category(),
                assessment.stageOverdue(), latest.etaSeconds(), latest.status(), latest.riderLocation(),
                latest.riderOnline(), latest.riderLastSeen(), roundedDistance(latest), latest.trackingUpdatedAt());
    }

    private Double roundedDistance(TrackingSnapshot facts) {
        return facts.remainingDistanceKm() == null ? null : Math.round(facts.remainingDistanceKm() * 100) / 100.0;
    }

    private String render(TrackingSnapshot facts, DelayClassifier.Assessment delay, AiProvider.Focus focus) {
        String stage = switch (facts.status()) {
            case PLACED -> "Your order has been placed.";
            case ACCEPTED -> "The restaurant has accepted your order.";
            case READY -> "Your order is ready at the restaurant.";
            case PICKED_UP -> "Your rider has picked up your order.";
            case DELIVERED -> "Your order has been delivered.";
            case CANCELLED -> "Your order has been cancelled.";
        };
        if (facts.terminal()) return stage;
        String detail = switch (delay.category()) {
            case AWAITING_PAYMENT -> "Payment is awaiting confirmation.";
            case AWAITING_RESTAURANT_ACCEPTANCE -> "Payment is verified. The restaurant has yet to accept your order.";
            case FOOD_PREPARATION -> "The order is awaiting the restaurant's ready update.";
            case AWAITING_RIDER -> "We are finding an available rider.";
            case RIDER_OFFER_PENDING -> "A rider offer is awaiting acceptance.";
            case RIDER_EN_ROUTE_TO_PICKUP -> "A rider is assigned to pick it up.";
            case RIDER_OFFLINE -> "The rider's current location is temporarily unavailable.";
            case DELIVERY_IN_PROGRESS -> "Delivery is in progress.";
            case DISPATCH_FAILURE -> "Dispatch could not proceed.";
            default -> "Current dispatch or location information is unavailable.";
        };
        String estimate = facts.etaSeconds() == null ? "An updated ETA is unavailable."
                : facts.etaSeconds() == 0 ? "The rider's recorded location is at your destination. The delivery is still in progress."
                : "The current arrival estimate is about " + facts.etaMinutes() + (facts.etaMinutes() == 1 ? " minute." : " minutes.");
        Double km = roundedDistance(facts);
        if (km != null) detail += String.format(Locale.ROOT, " Estimated remaining route distance is %.2f km.", km);
        String late = delay.stageOverdue() ? " This stage has exceeded its usual time threshold. The underlying cause is unknown." : "";
        return switch (focus) {
            case ETA -> estimate + " " + stage + " " + detail + late;
            case DELAY -> detail + late + " " + stage + " " + estimate;
            case STATUS -> stage + " " + detail + late + " " + estimate;
        };
    }
}
