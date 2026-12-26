package com.tomatolive.order;

import com.tomatolive.order.OrderDtos.*;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;

@RestController
@RequestMapping("/api/orders")
@SecurityRequirement(name = "bearer")
public class OrderController {
    private final OrderService service;

    public OrderController(OrderService service) { this.service = service; }

    @PostMapping
    public ResponseEntity<View> create(@AuthenticationPrincipal Jwt jwt,
                                       @RequestHeader("Idempotency-Key") String key,
                                       @Valid @RequestBody Create request) {
        var result = service.create(UUID.fromString(jwt.getSubject()), key, request);
        return ResponseEntity.status(result.created() ? 201 : 200).body(result.order());
    }
}
