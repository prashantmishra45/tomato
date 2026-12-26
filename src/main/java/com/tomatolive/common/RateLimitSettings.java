package com.tomatolive.common;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("tomato.rate-limit")
public record RateLimitSettings(
        boolean enabled,
        @Min(1) @Max(3600) int windowSeconds,
        @Min(1) @Max(10000) int defaultMax,
        @Min(1) @Max(10000) int authMax,
        @Min(1) @Max(10000) int supportMax,
        @Min(1) @Max(10000) int pingMax) {}
