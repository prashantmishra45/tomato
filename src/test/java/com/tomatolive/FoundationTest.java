package com.tomatolive;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.password.PasswordEncoder;

import static org.assertj.core.api.Assertions.assertThat;

class FoundationTest extends ApiTestBase {
    private static final String REGISTER = "/api/auth/register";
    private static final String LOGIN = "/api/auth/login";
    private static final String ME = "/api/auth/me";
    private static final String USER = """
            {"email":"Test@example.org","password":"test-only-password","role":"CUSTOMER"}
            """;
    @Autowired PasswordEncoder passwords;

    @Test
    void registrationLoginOwnershipAndConflict() {
        var account = post(REGISTER, USER, 201);
        assertThat(account.size()).isEqualTo(3);
        var hash = sql.queryForObject("select password_hash from users where email='test@example.org'", String.class);
        assertThat(hash).startsWith("$2");
        assertThat(passwords.matches("test-only-password", hash)).isTrue();
        var token = post(LOGIN, """
                {"email":"test@example.org","password":"test-only-password"}
                """, 200).get("token").asText();
        assertThat(get(ME, token, 200).get("id")).isEqualTo(account.get("id"));
        get("/api/admin/me", token, 403);
        post(REGISTER, USER.toLowerCase().replace("customer", "CUSTOMER"), 409);
        post(LOGIN, USER.replace("test-only-password", "wrong"), 401);
    }

    @Test
    void publicProfileRegistration() {
        var rider = post(REGISTER, """
                {"email":"rider@example.org","password":"test-only-password","role":"RIDER","capacity":3}
                """, 201);
        assertThat(sql.queryForObject("select capacity from riders where id=cast(? as uuid)",
                Integer.class, rider.get("id").asText())).isEqualTo(3);
        var restaurant = post(REGISTER, """
                {"email":"kitchen@example.org","password":"test-only-password","role":"RESTAURANT","lat":23,"lng":85}
                """, 201);
        assertThat(sql.queryForObject("select lat from restaurants where id=cast(? as uuid)",
                Double.class, restaurant.get("id").asText())).isEqualTo(23.0);
    }

    @Test
    void adminIsProvisionedOnlyByConfiguration() {
        post(REGISTER, USER.replace("CUSTOMER", "ADMIN"), 403);
        var admin = post(LOGIN, USER.replace("Test@", "admin@"), 200);
        assertThat(get("/api/admin/me", admin.get("token").asText(), 200).get("role").asText()).isEqualTo("ADMIN");
    }

    @Test
    void rejectsBadInputAndCredentials() {
        get(ME, null, 401);
        get(ME, "invalid.jwt.value", 401);
        post(LOGIN, USER.replace("Test@", "missing@"), 401);
        post(REGISTER, "{", 400);
        post(REGISTER, USER.replace("Test@", ""), 400);
        post(REGISTER, USER.replace("CUSTOMER", "RIDER"), 400);
        post(REGISTER, USER.replace("CUSTOMER", "RESTAURANT"), 400);
        post(REGISTER, USER.replace("test-only-password", "short"), 400);
    }

    @Test
    void disabledEvaluatorIsAbsent() {
        post("/api/eval/actors", "{}", 404);
        assertThat(get("/v3/api-docs", null, 200).get("paths").has("/api/eval/actors")).isFalse();
    }

    @Test
    void migrationAndPublicOperations() {
        assertThat(sql.queryForObject("select count(*) from flyway_schema_history where version='1' and success",
                Integer.class)).isOne();
        assertThat(get("/actuator/health", null, 200).toString()).isEqualTo("{\"status\":\"UP\"}");
        get("/actuator/env", null, 401);
        var docs = http.getForEntity("/docs", String.class);
        if (docs.getStatusCode().is3xxRedirection()) {
            docs = http.getForEntity(docs.getHeaders().getLocation(), String.class);
        }
        assertThat(docs.getBody()).contains("swagger-ui");
        assertThat(get("/v3/api-docs", null, 200).get("paths").has(LOGIN)).isTrue();
    }
}
