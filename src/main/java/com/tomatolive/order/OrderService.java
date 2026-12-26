package com.tomatolive.order;

import com.tomatolive.order.OrderDtos.*;
import com.tomatolive.auth.AuthDtos.Identity;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.UUID;

@Service
public class OrderService {
    private final OrderRepository orders;

    private final OrderOutbox outbox;

    public OrderService(OrderRepository orders, OrderOutbox outbox) {
        this.outbox = outbox;
        this.orders = orders;
    }

    @Transactional(readOnly = true)
    public View read(UUID id, Identity caller) {
        return View.of(authorized(orders.findById(id), caller));
    }

    @Transactional
    public View update(UUID id, Identity caller, OrderStatus next) {
        Order order = authorized(orders.lockById(id), caller);
        OrderStatus previous = order.status();
        TransitionPolicy.require(previous, next, order.paymentStatus(), caller.role(), false);
        order.transition(next);
        orders.history(id, previous.name(), next.name(), caller.id());
        if (next == OrderStatus.READY) outbox.ready(order);
        return View.of(order);
    }

    private Order authorized(Optional<Order> found, Identity caller) {
        Order order = found.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found"));
        boolean allowed = switch (caller.role()) {
            case ADMIN -> true;
            case CUSTOMER -> caller.id().equals(order.customerId());
            case RESTAURANT -> caller.id().equals(order.restaurantId());
            case RIDER -> false; // Phase 4 must verify the actual assignment.
        };
        if (!allowed) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Order access denied");
        return order;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Creation create(UUID customer, String key, Create request) {
        if (key.isBlank() || key.length() > 128) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid Idempotency-Key");
        }
        String fingerprint = request.fingerprint();
        int inserted = orders.insert(UUID.randomUUID(), customer, request.restaurantId(),
                request.deliveryLat().doubleValue(), request.deliveryLng().doubleValue(),
                request.total().setScale(2), key, fingerprint);

        // A separate READ COMMITTED statement sees the winner after ON CONFLICT waits.
        var order = orders.findByCustomerIdAndIdempotencyKey(customer, key)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Restaurant not found"));
        if (!order.fingerprint().equals(fingerprint)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Idempotency-Key reused with different order");
        }
        if (inserted == 1) orders.history(order.id(), null, order.status().name(), customer);
        return new Creation(View.of(order), inserted == 1);
    }
}
