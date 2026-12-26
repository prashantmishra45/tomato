package com.tomatolive;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.*;
import org.springframework.http.*;
import org.springframework.test.context.TestPropertySource;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.IntFunction;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

@TestPropertySource(properties = {"tomato.eval-enabled=true", "tomato.eval-max-actors=5"})
class OrderApiTest extends ApiTestBase {
    private static final String ORDERS = "/api/orders";
    private String customer, other, kitchen, wrongKitchen, rider, restaurantId, body;

    @BeforeEach
    void actors() {
        var actors = post("/api/eval/actors", """
                {"riders":1,"customers":2,"restaurants":2,"near":{"lat":23,"lng":85},"rider_capacity":2}
                """, 200);
        customer = actors.at("/customers/0/token").asText();
        other = actors.at("/customers/1/token").asText();
        kitchen = actors.at("/restaurants/0/token").asText();
        wrongKitchen = actors.at("/restaurants/1/token").asText();
        rider = actors.at("/riders/0/token").asText();
        restaurantId = actors.at("/restaurants/0/id").asText();
        body = """
                {"restaurant_id":"%s","delivery_lat":23.5,"delivery_lng":85,"total":500.00}
                """.formatted(restaurantId);
    }

    private ResponseEntity<JsonNode> send(String path, String token, String key, String json, String signature) {
        var headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (token != null) headers.setBearerAuth(token);
        if (key != null) headers.set("Idempotency-Key", key);
        if (signature != null) headers.set("X-Signature", signature);
        return http.postForEntity(path, new HttpEntity<>(json, headers), JsonNode.class);
    }

    private JsonNode create(String token, String key, String json, int status) {
        return check(send(ORDERS, token, key, json, null), status);
    }

    private String admin() {
        return post("/api/auth/login", """
                {"email":"admin@example.org","password":"test-only-password"}
                """, 200).get("token").asText();
    }

    private int count(String query, String id) {
        return sql.queryForObject("select count(*) from " + query, Integer.class, UUID.fromString(id));
    }

    private List<ResponseEntity<JsonNode>> race(int size, IntFunction<ResponseEntity<JsonNode>> action)
            throws Exception {
        var gate = new CyclicBarrier(size);
        var pool = Executors.newFixedThreadPool(size);
        try {
            var calls = IntStream.range(0, size).mapToObj(i -> pool.submit(() -> {
                gate.await(10, TimeUnit.SECONDS);
                return action.apply(i);
            })).toList();
            var results = new ArrayList<ResponseEntity<JsonNode>>();
            for (var call : calls) results.add(call.get(20, TimeUnit.SECONDS));
            return results;
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void createsAndNormalizesRetriesWithinCustomerScope() {
        var order = create(customer, "same", body, 201);
        String id = order.get("id").asText();
        assertThat(order.get("status").asText()).isEqualTo("PLACED");
        assertThat(order.get("payment_status").asText()).isEqualTo("PENDING");
        assertThat(order.get("total").decimalValue()).isEqualByComparingTo("500");
        assertThat(count("""
                orders o join restaurants r on r.id=o.restaurant_id
                where o.id=? and o.pickup_lat=r.lat and o.pickup_lng=r.lng
                """, id)).isOne();
        var retry = create(customer, "same", """
                { "total":500, "delivery_lng":85.0, "delivery_lat":23.50, "restaurant_id":"%s" }
                """.formatted(restaurantId), 200);
        assertThat(retry).isEqualTo(order);
        create(customer, "same", body.replace("500", "501"), 409);
        assertThat(create(other, "same", body, 201).get("id").asText()).isNotEqualTo(id);
    }

    @Test
    void rejectsInvalidInputAndRoles() {
        for (String key : new String[]{null, " ", "x".repeat(129)}) create(customer, key, body, 400);
        for (String total : List.of("0", "-1", "1.234", "1000000000000", "null")) {
            create(customer, "bad", body.replace("500.00", total), 400);
        }
        create(customer, "bad", body.replace("23.5", "91"), 400);
        create(customer, "bad", body.replace(":85", ":-181"), 400);
        create(customer, "bad", body.replace(restaurantId, "bad"), 400);
        create(customer, "bad", body.replace(restaurantId, UUID.randomUUID().toString()), 404);
        create(null, "bad", body, 401);
        for (String token : List.of(kitchen, rider, admin())) create(token, "bad", body, 403);
        post("/api/eval/actors", """
                {"riders":6,"customers":0,"restaurants":0,"near":{"lat":23,"lng":85},"rider_capacity":2}
                """, 400);
    }

    @Test
    void concurrentCreationHasOneWinnerAndOneHistoryEntry() throws Exception {
        String key = UUID.randomUUID().toString();
        var responses = race(12, i -> send(ORDERS, customer, key, body, null));
        assertThat(responses.stream().filter(r -> r.getStatusCode().value() == 201).count()).isOne();
        String id = responses.getFirst().getBody().get("id").asText();
        for (var result : responses) {
            assertThat(result.getStatusCode().value()).isIn(200, 201);
            assertThat(result.getBody().get("id").asText()).isEqualTo(id);
        }
        assertThat(sql.queryForObject("select count(*) from orders where idempotency_key=?", Integer.class, key)).isOne();
        assertThat(count("order_status_history where order_id=?", id)).isOne();
    }

    private String place() {
        return create(customer, UUID.randomUUID().toString(), body, 201).get("id").asText();
    }

    private ResponseEntity<JsonNode> change(String id, String token, String status) {
        return send(ORDERS + "/" + id + "/status", token, null, "{\"status\":\"" + status + "\"}", null);
    }

    @Test
    void restrictsReadsAndUpdates() {
        String id = place();
        String path = ORDERS + "/" + id;
        String admin = admin();
        for (String token : List.of(customer, kitchen, admin)) get(path, token, 200);
        for (String token : List.of(other, wrongKitchen, rider)) {
            get(path, token, 403);
            check(change(id, token, "CANCELLED"), 403);
        }
        get(ORDERS + "/" + UUID.randomUUID(), customer, 404);
        get(ORDERS + "/bad", customer, 400);
        check(change(id, wrongKitchen, "ACCEPTED"), 403);
        check(change(id, customer, "ACCEPTED"), 403);
        check(change(id, customer, "READY"), 403);
        check(change(id, admin, "ACCEPTED"), 403);
        check(change(id, kitchen, "ACCEPTED"), 409);
        check(change(id, kitchen, "READY"), 409);
        check(change(id, kitchen, "UNKNOWN"), 400);
        assertThat(count("order_status_history where order_id=?", id)).isOne();
    }

    @Test
    void cancelsPlacedAndRejectsReactivation() {
        for (String token : List.of(customer, kitchen, admin())) {
            String id = place();
            check(change(id, token, "CANCELLED"), 200);
            check(change(id, token, "CANCELLED"), 409);
            check(change(id, kitchen, "ACCEPTED"), 409);
            assertThat(count("order_status_history where order_id=?", id)).isEqualTo(2);
        }
    }
}
