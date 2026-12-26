package com.tomatolive.dispatch;

import jakarta.validation.constraints.*;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("tomato.dispatch.bonus")
public record DispatchBonusSettings(
        boolean batchingEnabled,
        @DecimalMin("0.05") @DecimalMax("20") double batchMaxPickupKm,
        @DecimalMin("0.05") @DecimalMax("20") double batchMaxDropoffKm,
        @DecimalMin("0.05") @DecimalMax("30") double batchMaxDetourKm,
        boolean surgeEnabled,
        @DecimalMin("0.1") @DecimalMax("100") double surgeRatioThreshold,
        @DecimalMin("1.0") @DecimalMax("5.0") double surgeMaxMultiplier,
        @DecimalMin("0.0") @DecimalMax("10.0") double surgeCapacityWeightKm) {}
