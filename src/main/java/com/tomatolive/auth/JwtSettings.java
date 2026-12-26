package com.tomatolive.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;
import java.time.Duration;

@ConfigurationProperties("tomato.jwt")
public record JwtSettings(String secret, Duration ttl) {
    public JwtSettings {
        if (ttl == null || ttl.toSeconds() < 1) {
            throw new IllegalArgumentException("JWT_TTL must be at least one second");
        }
    }

    @Override public String toString() { return "JwtSettings[redacted]"; }
}
