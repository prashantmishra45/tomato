package com.tomatolive.auth;

import com.tomatolive.auth.AuthDtos.*;
import com.tomatolive.user.Role;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;

@RestController
public class AuthController {
    private final AuthService service;

    public AuthController(AuthService service) { this.service = service; }

    @PostMapping("/api/auth/register")
    @ResponseStatus(HttpStatus.CREATED)
    public Session register(@Valid @RequestBody Register request) {
        return service.register(request);
    }

    @PostMapping("/api/auth/login")
    public Session login(@Valid @RequestBody Login request) {
        return service.login(request);
    }

    @GetMapping({"/api/auth/me", "/api/admin/me"})
    @SecurityRequirement(name = "bearer")
    public Identity me(@AuthenticationPrincipal Jwt jwt) {
        return new Identity(UUID.fromString(jwt.getSubject()), Role.valueOf(jwt.getClaimAsString("role")));
    }
}
