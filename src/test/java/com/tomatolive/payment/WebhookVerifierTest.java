package com.tomatolive.payment;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import java.time.*;
import java.util.List;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class WebhookVerifierTest {
    private final Clock clock = Clock.fixed(Instant.ofEpochSecond(1000), ZoneOffset.UTC);
    private final String header = "t=1000,v1=" + "a".repeat(64);

    @Test
    void missingConfigurationFailsClosed() {
        var verifier = new WebhookVerifier(clock, "", 300);
        assertThatThrownBy(() -> verifier.verify(List.of(header), new byte[0]))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("503");
    }

    @Test
    void rejectsAmbiguousHeaders() {
        var verifier = new WebhookVerifier(clock, "test-only", 300);
        for (var headers : List.of(List.of(header, header), List.of(header + ",t=1000"),
                List.of(header + ",v1=" + "0".repeat(64)), List.of(header.replace("a","z")))) {
            assertThatThrownBy(() -> verifier.verify(headers, new byte[0]))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("401");
        }
    }
}
