package com.tomatolive;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.*;
import org.springframework.test.context.TestPropertySource;
import java.util.UUID;
import static org.assertj.core.api.Assertions.assertThat;

@TestPropertySource(properties = {
        "tomato.eval-enabled=true",
        "tomato.rate-limit.enabled=true",
        "tomato.rate-limit.window-seconds=60",
        "tomato.rate-limit.default-max=10",
        "tomato.rate-limit.auth-max=2",
        "tomato.rate-limit.support-max=2",
        "tomato.rate-limit.ping-max=2"
})
class RateLimitApiTest extends ApiTestBase {
    @Autowired StringRedisTemplate redis;

    @BeforeEach
    void clearLimits() {
        var keys = redis.keys("tomato:ratelimit:*");
        if (keys != null && !keys.isEmpty()) redis.delete(keys);
    }

    private ResponseEntity<JsonNode> ping(UUID id, String token) {
        var headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(token);
        return http.postForEntity("/api/riders/" + id + "/location",
                new HttpEntity<>("{\"lat\":23.3441,\"lng\":85.3096}", headers), JsonNode.class);
    }

    @Test
    void enforcesPerUserPingLimitWithStandardHeaders() {
        var batch = post("/api/eval/actors", """
                {"riders":2,"customers":0,"restaurants":0,"near":{"lat":23.3441,"lng":85.3096},"rider_capacity":1}
                """, 200);
        var r1 = batch.at("/riders/0");
        var r2 = batch.at("/riders/1");
        var id1 = UUID.fromString(r1.get("id").asText());
        var id2 = UUID.fromString(r2.get("id").asText());

        var first = ping(id1, r1.get("token").asText());
        check(first, 200);
        assertThat(first.getHeaders().getFirst("X-RateLimit-Limit")).isEqualTo("2");
        assertThat(first.getHeaders().getFirst("X-RateLimit-Remaining")).isEqualTo("1");

        var second = ping(id1, r1.get("token").asText());
        check(second, 200);
        assertThat(second.getHeaders().getFirst("X-RateLimit-Remaining")).isEqualTo("0");

        var blocked = ping(id1, r1.get("token").asText());
        check(blocked, 429);
        assertThat(blocked.getHeaders().getFirst("Retry-After")).isNotBlank();

        // Second rider has an independent quota bucket.
        check(ping(id2, r2.get("token").asText()), 200);
    }

    @Test
    void enforcesAuthLimitAndExemptsHealthDocsAndWebhook() {
        for (int i = 0; i < 2; i++) {
            var res = http.postForEntity("/api/auth/login",
                    new HttpEntity<>("{\"email\":\"missing@example.org\",\"password\":\"wrong-password-1\"}", jsonHeaders()),
                    JsonNode.class);
            check(res, 401);
        }
        var blocked = http.postForEntity("/api/auth/login",
                new HttpEntity<>("{\"email\":\"missing@example.org\",\"password\":\"wrong-password-1\"}", jsonHeaders()),
                JsonNode.class);
        check(blocked, 429);

        // Exempt operational and webhook paths remain unaffected.
        for (int i = 0; i < 5; i++) {
            assertThat(http.getForEntity("/actuator/health", JsonNode.class).getStatusCode()).isEqualTo(HttpStatus.OK);
            assertThat(http.getForEntity("/docs", String.class).getStatusCode().is2xxSuccessful()).isTrue();
            var wh = http.postForEntity("/api/payments/webhook",
                    new HttpEntity<>("{}", jsonHeaders()), JsonNode.class);
            assertThat(wh.getStatusCode()).isNotEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        }
    }

    @Test
    void rateLimitsInvalidBearerJwtAttemptsWithoutWeakeningSecurity() {
        var batch = post("/api/eval/actors", """
                {"riders":1,"customers":0,"restaurants":0,"near":{"lat":23.3441,"lng":85.3096},"rider_capacity":1}
                """, 200);
        String validToken = batch.at("/riders/0/token").asText();

        var badHeaders = new HttpHeaders();
        badHeaders.setBearerAuth("invalid.forged.token");
        for (int i = 0; i < 2; i++) {
            var res = http.exchange("/api/auth/me", HttpMethod.GET, new HttpEntity<>(badHeaders), JsonNode.class);
            check(res, 401);
            assertThat(res.getHeaders().getFirst("WWW-Authenticate")).isEqualTo("Bearer");
            assertThat(res.getHeaders().getFirst("X-RateLimit-Limit")).isEqualTo("2");
        }
        var blocked = http.exchange("/api/auth/me", HttpMethod.GET, new HttpEntity<>(badHeaders), JsonNode.class);
        check(blocked, 429);
        assertThat(blocked.getHeaders().getFirst("Retry-After")).isNotBlank();

        // A valid bearer token on its own user quota still authenticates and succeeds.
        var goodHeaders = new HttpHeaders();
        goodHeaders.setBearerAuth(validToken);
        var ok = http.exchange("/api/auth/me", HttpMethod.GET, new HttpEntity<>(goodHeaders), JsonNode.class);
        check(ok, 200);
    }

    @Test
    void directClientsCannotResetTheAuthQuotaWithForwardedHeaders() {
        for (int attempt = 1; attempt <= 3; attempt++) {
            var headers = jsonHeaders();
            headers.setBearerAuth("invalid.forged.token");
            headers.set("X-Forwarded-For", "192.0.2." + attempt);
            var response = http.exchange("/api/auth/me", HttpMethod.GET, new HttpEntity<>(headers), JsonNode.class);
            check(response, attempt == 3 ? 429 : 401);
        }
    }

    @Test
    void missingCredentialsConsumeOneAuthAttemptPerRequest() {
        get("/api/auth/me", null, 401);
        get("/api/auth/me", null, 401);
        get("/api/auth/me", null, 429);
    }

    private HttpHeaders jsonHeaders() {
        var h = new HttpHeaders();
        h.setContentType(MediaType.APPLICATION_JSON);
        return h;
    }
}
