package com.tomatolive.order;

import com.tomatolive.tracking.TrackingChange;
import org.springframework.context.ApplicationEventPublisher;

import com.tomatolive.order.OrderDtos.*;
import com.tomatolive.auth.AuthDtos.Identity;
import com.tomatolive.dispatch.AssignmentService;
import com.tomatolive.dispatch.AssignmentService.Assignment;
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

    private final AssignmentService assignments;

    private final ApplicationEventPublisher events;

    public OrderService(OrderRepository orders, OrderOutbox outbox, AssignmentService assignments, ApplicationEventPublisher events) {
        this.events = events;
        this.assignments = assignments;
        this.outbox = outbox;
        this.orders = orders;
    }

    @Transactional(readOnly = true)
    public View read(UUID id, Identity caller) {
        var order = requireOrder(orders.findById(id));
        var assignment = assignments.find(id);
        authorize(order, caller, assignedTo(caller, assignment));
        return view(order, assignment);
    }

    @Transactional
    public View update(UUID id, Identity caller, OrderStatus next) {
        Order order = requireOrder(orders.lockById(id));
        var assignment = assignments.find(id);
        boolean assigned = assignedTo(caller, assignment);
        authorize(order, caller, assigned);
        OrderStatus previous = order.status();
        TransitionPolicy.require(previous, next, order.paymentStatus(), caller.role(), assigned);
        order.transition(next);
        orders.history(id, previous.name(), next.name(), caller.id());
        if (next == OrderStatus.READY) outbox.ready(order);
        if (next == OrderStatus.DELIVERED) assignments.release(assignment.orElseThrow());
        events.publishEvent(TrackingChange.order(id));
        return view(order, assignment);
    }

    private Order requireOrder(Optional<Order> found) {
        return found.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found"));
    }

    private boolean assignedTo(Identity caller, Optional<Assignment> assignment) {
        return assignment.filter(value -> value.riderId().equals(caller.id())).isPresent();
    }

    private View view(Order order, Optional<Assignment> assignment) {
        return View.of(order, assignment.map(Assignment::riderId).orElse(null));
    }

    private void authorize(Order order, Identity caller, boolean assigned) {
        boolean allowed = switch (caller.role()) {
            case ADMIN -> true;
            case CUSTOMER -> caller.id().equals(order.customerId());
            case RESTAURANT -> caller.id().equals(order.restaurantId());
            case RIDER -> assigned;
        };
        if (!allowed) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Order access denied");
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
        return new Creation(view(order, inserted == 1 ? Optional.empty() : assignments.find(order.id())), inserted == 1);
    }
}
