package com.tomatolive;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.*;
import java.security.SecureRandom;
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@DirtiesContext
@Testcontainers
abstract class ApiTestBase {
    @Container static PostgreSQLContainer<?> db = new PostgreSQLContainer<>("postgres:16-alpine");
    @Container static GenericContainer<?> redis = new GenericContainer<>("redis:7-alpine").withExposedPorts(6379);

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        byte[] key = new byte[32];
        new SecureRandom().nextBytes(key);
        registry.add("JWT_SECRET", () -> Base64.getEncoder().encodeToString(key));
        registry.add("DB_URL", db::getJdbcUrl);
        registry.add("DB_USER", db::getUsername);
        registry.add("DB_PASSWORD", db::getPassword);
        registry.add("REDIS_URL", () -> "redis://" + redis.getHost() + ":" + redis.getMappedPort(6379));
        registry.add("ADMIN_EMAIL", () -> "admin@example.org");
        registry.add("ADMIN_PASSWORD", () -> "test-only-password");
    }

    @Autowired TestRestTemplate http;
    @Autowired JdbcTemplate sql;

    JsonNode post(String path, String json, int status) {
        var headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        return check(http.postForEntity(path, new HttpEntity<>(json, headers), JsonNode.class), status);
    }

    JsonNode get(String path, String token, int status) {
        var headers = new HttpHeaders();
        if (token != null) headers.setBearerAuth(token);
        return check(http.exchange(path, HttpMethod.GET, new HttpEntity<>(headers), JsonNode.class), status);
    }

    private JsonNode check(ResponseEntity<JsonNode> response, int status) {
        assertThat(response.getStatusCode().value()).isEqualTo(status);
        var body = response.getBody();
        assertThat(body).isNotNull();
        if (status >= 400) {
            assertThat(body.size()).isEqualTo(3);
            assertThat(body.path("status").asInt()).isEqualTo(status);
            assertThat(body.path("error").asText()).isEqualTo(HttpStatus.valueOf(status).name());
            assertThat(body.path("message").asText()).isNotBlank();
        }
        return body;
    }
}
