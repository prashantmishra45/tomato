package com.tomatolive.ai;

import jakarta.validation.constraints.*;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("tomato.ai")
record AiSettings(Provider provider, String apiKey, @NotBlank String model,
                  @Min(1) @Max(30) int timeoutSeconds, @Min(1) @Max(8) int maxToolCalls,
                  @Min(32) @Max(512) int maxResponseTokens) {
    enum Provider { FALLBACK, GROQ }
    @Override public String toString() { return "AiSettings[provider=" + provider + "]"; }
}
