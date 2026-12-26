package com.tomatolive.order;

import com.tomatolive.order.OrderDtos.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.UUID;

@Service
public class OrderService {
    private final OrderRepository orders;

    public OrderService(OrderRepository orders) {
        this.orders = orders;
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
