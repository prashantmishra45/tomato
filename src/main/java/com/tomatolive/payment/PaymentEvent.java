package com.tomatolive.payment;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.util.UUID;

record PaymentEvent(@NotBlank @Size(max = 128) @Pattern(regexp = "[^\\p{Cntrl}]+") String id,
                    @NotNull @Pattern(regexp = "payment[.]succeeded") String type,
                    @Valid @NotNull Data data) {
    record Data(@JsonProperty("order_id") @NotNull UUID orderId,
                @NotNull @Positive @Digits(integer = 12, fraction = 2) BigDecimal amount) {}
}
