package com.tomatolive.order;

import com.tomatolive.user.Role;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import static com.tomatolive.order.OrderStatus.*;

final class TransitionPolicy {
    private TransitionPolicy() {}

    // Caller must already have verified ownership or resolved the assignment under lock.
    static void require(OrderStatus from, OrderStatus to, PaymentStatus payment, Role role, boolean assigned) {
        boolean permitted = switch (to) {
            case CANCELLED -> role == Role.CUSTOMER || role == Role.RESTAURANT || role == Role.ADMIN;
            case ACCEPTED, READY -> role == Role.RESTAURANT;
            case PICKED_UP, DELIVERED -> role == Role.RIDER && assigned;
            case PLACED -> true;
        };
        if (!permitted) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Action not permitted");

        boolean legal = switch (from) {
            case PLACED -> to == CANCELLED || (to == ACCEPTED && payment == PaymentStatus.SUCCEEDED);
            case ACCEPTED -> to == READY || (to == CANCELLED && role != Role.CUSTOMER);
            case READY -> to == PICKED_UP;
            case PICKED_UP -> to == DELIVERED;
            case CANCELLED, DELIVERED -> false;
        };
        if (!legal) throw new ResponseStatusException(HttpStatus.CONFLICT, "Transition blocked by order or payment state");
    }
}
