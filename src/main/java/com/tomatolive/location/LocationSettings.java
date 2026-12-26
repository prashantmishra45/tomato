package com.tomatolive.location;

import jakarta.validation.constraints.*;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("tomato.location")
public record LocationSettings(@Min(1) @Max(3600) int offlineTimeoutSeconds,
                               @Min(1) @Max(3600) int cleanupIntervalSeconds,
                               @DecimalMin("0.001") @DecimalMax("100") double searchRadiusKm) {
    long timeoutMillis() {
        return offlineTimeoutSeconds * 1000L;
    }

    boolean fresh(long now, long seen) {
        return seen <= now && seen > now - timeoutMillis();
    }
}
