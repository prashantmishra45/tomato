package com.tomatolive.dispatch;

import jakarta.validation.constraints.*;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("tomato.dispatch")
record DispatchSettings(boolean enabled, @Min(1) @Max(300) int offerSeconds,
                        @Min(1) @Max(8) int workers, @Min(1) @Max(100) int batch,
                        @Min(100) @Max(10000) long pollMillis, @Min(1) @Max(300) int retrySeconds,
                        @Min(1) @Max(30) int expirySeconds, @Min(30) @Max(600) int reclaimSeconds) {}
