package com.tomatolive.payment;

import com.tomatolive.tracking.TrackingChange;
import org.springframework.context.ApplicationEventPublisher;

import com.tomatolive.order.OrderRepository;
import com.tomatolive.order.PaymentStatus;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import java.time.Clock;

@Service
public class PaymentService {
    private final OrderRepository orders;
    private final PaymentRepository payments;
    private final Clock clock;

    private final ApplicationEventPublisher events;

    public PaymentService(OrderRepository orders, PaymentRepository payments, Clock clock, ApplicationEventPublisher events) {
        this.events = events;
        this.orders = orders;
        this.payments = payments;
        this.clock = clock;
    }

    @Transactional
    public void apply(PaymentEvent event, String fingerprint) {
        var order = orders.lockById(event.data().orderId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found"));
        var amount = event.data().amount().setScale(2);
        if (order.total().compareTo(amount) != 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Amount does not match order");
        }
        if (!payments.claim(event, fingerprint)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Event already processed");
        }
        if (order.paymentStatus() == PaymentStatus.SUCCEEDED) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Order already paid");
        }
        payments.insert(order.id(), event.id(), amount);
        // A late verified success is financial evidence even for a cancelled order.
        order.recordPayment(clock.instant());
        events.publishEvent(TrackingChange.order(order.id()));
    }
}
