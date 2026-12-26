package com.tomatolive.payment;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.util.HexFormat;
import java.util.List;
import java.util.regex.Pattern;

import static java.nio.charset.StandardCharsets.UTF_8;

@Component
final class WebhookVerifier {
    private static final Pattern HEADER = Pattern.compile("t=([0-9]{1,12}),[ \\t]*v1=([a-fA-F0-9]{64})");
    private final Clock clock;
    private final int tolerance;
    private final SecretKeySpec key;

    WebhookVerifier(Clock clock, @Value("${tomato.payment.secret}") String secret,
                    @Value("${tomato.payment.tolerance-seconds}") int tolerance) {
        if (tolerance < 0) throw new IllegalArgumentException("Negative webhook tolerance");
        this.clock = clock;
        this.tolerance = tolerance;
        key = secret.isBlank() ? null : new SecretKeySpec(secret.getBytes(UTF_8), "HmacSHA256");
    }

    void verify(List<String> signatures, byte[] body) {
        if (key == null) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Payment verification unavailable");
        }
        if (signatures == null || signatures.size() != 1) throw invalid();
        var matcher = HEADER.matcher(signatures.getFirst());
        if (!matcher.matches()) throw invalid();
        String timestamp = matcher.group(1);
        if (Math.abs(clock.instant().getEpochSecond() - Long.parseLong(timestamp)) > tolerance) throw invalid();
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            mac.update((timestamp + ".").getBytes(UTF_8));
            if (!MessageDigest.isEqual(mac.doFinal(body), HexFormat.of().parseHex(matcher.group(2)))) throw invalid();
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid webhook signature");
    }
}
