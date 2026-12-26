package com.tomatolive.order;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static com.tomatolive.order.OrderStatus.*;
import static com.tomatolive.order.PaymentStatus.*;
import static com.tomatolive.user.Role.*;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class TransitionPolicyTest {
    @Test
    void paidLifecycleRequiresAssignmentForBothRiderActions() {
        TransitionPolicy.require(PLACED, ACCEPTED, SUCCEEDED, RESTAURANT, false);
        TransitionPolicy.require(ACCEPTED, READY, SUCCEEDED, RESTAURANT, false);
        TransitionPolicy.require(READY, PICKED_UP, SUCCEEDED, RIDER, true);
        TransitionPolicy.require(PICKED_UP, DELIVERED, SUCCEEDED, RIDER, true);
        assertThatThrownBy(() -> TransitionPolicy.require(READY, PICKED_UP, SUCCEEDED, RIDER, false))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> TransitionPolicy.require(PICKED_UP, DELIVERED, SUCCEEDED, RIDER, false))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void terminalOrdersCannotReopenOrRepeat() {
        for (var next : OrderStatus.values()) {
            for (var role : com.tomatolive.user.Role.values()) {
                for (var terminal : new OrderStatus[]{CANCELLED, DELIVERED}) {
                    assertThatThrownBy(() -> TransitionPolicy.require(terminal, next, SUCCEEDED, role, true))
                            .isInstanceOf(ResponseStatusException.class);
                }
            }
        }
    }
}
