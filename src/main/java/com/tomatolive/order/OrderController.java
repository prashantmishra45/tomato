package com.tomatolive.order;

import com.tomatolive.order.OrderDtos.*;
import com.tomatolive.auth.AuthDtos.Identity;
import com.tomatolive.user.Role;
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

    @GetMapping("/{id}")
    public View read(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt) {
        return service.read(id, caller(jwt));
    }

    @PostMapping("/{id}/status")
    public View update(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Change request) {
        return service.update(id, caller(jwt), request.status());
    }

    private Identity caller(Jwt jwt) {
        return new Identity(UUID.fromString(jwt.getSubject()), Role.valueOf(jwt.getClaimAsString("role")));
    }

    @PostMapping
    public ResponseEntity<View> create(@AuthenticationPrincipal Jwt jwt,
                                       @RequestHeader("Idempotency-Key") String key,
                                       @Valid @RequestBody Create request) {
        var result = service.create(UUID.fromString(jwt.getSubject()), key, request);
        return ResponseEntity.status(result.created() ? 201 : 200).body(result.order());
    }
}
