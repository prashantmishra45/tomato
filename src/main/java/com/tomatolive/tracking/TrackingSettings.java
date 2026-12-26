package com.tomatolive.tracking;

import jakarta.validation.constraints.*;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("tomato.tracking")
public record TrackingSettings(boolean enabled, @Min(1) @Max(3600) int timeoutSeconds,
        @Min(1) @Max(60) int heartbeatSeconds, @Min(1) @Max(5000) int maxConnections,
        @Min(1) @Max(50) int perCustomer, @Min(1) @Max(60) int reconcileSeconds,
        @Min(1) @Max(150) int averageSpeedKmh, @DecimalMin("1") @DecimalMax("5") double roadMultiplier,
        @Min(0) @Max(1800) int pickupBufferSeconds) {}
