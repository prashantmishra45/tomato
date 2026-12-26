package com.tomatolive.order;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Entity(name = "DeliveryOrder")
@Table(name = "orders")
public class Order {
    @Id private UUID id;
    private UUID customerId;
    private UUID restaurantId;
    private double pickupLat;
    private double pickupLng;
    private double deliveryLat;
    private double deliveryLng;
    @Column(precision = 14, scale = 2)
    private BigDecimal total;
    @Enumerated(EnumType.STRING)
    private OrderStatus status;
    @Enumerated(EnumType.STRING)
    private PaymentStatus paymentStatus;
    private String idempotencyKey;
    private String fingerprint;
    private Instant createdAt;
    private Instant updatedAt;

    protected Order() {}

    public void recordPayment(Instant verifiedAt) {
        paymentStatus = PaymentStatus.SUCCEEDED;
        updatedAt = verifiedAt;
    }

    void transition(OrderStatus next) {
        status = next;
        updatedAt = Instant.now();
    }

    public double pickupLat() { return pickupLat; }
    public double pickupLng() { return pickupLng; }
    public UUID id() { return id; }
    public BigDecimal total() { return total; }
    public PaymentStatus paymentStatus() { return paymentStatus; }
    UUID customerId() { return customerId; }
    UUID restaurantId() { return restaurantId; }
    public OrderStatus status() { return status; }
    String fingerprint() { return fingerprint; }
    double deliveryLat() { return deliveryLat; }
    double deliveryLng() { return deliveryLng; }
    Instant createdAt() { return createdAt; }
    Instant updatedAt() { return updatedAt; }
}
