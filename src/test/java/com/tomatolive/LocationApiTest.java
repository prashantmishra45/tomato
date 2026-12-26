package com.tomatolive;

import com.fasterxml.jackson.databind.JsonNode;
import com.tomatolive.location.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.*;
import org.springframework.test.context.TestPropertySource;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;

@TestPropertySource(properties = {"tomato.eval-enabled=true", "tomato.location.cleanup-interval-seconds=3600"})
class LocationApiTest extends ApiTestBase {
    private static final String GEO = "tomato:location:{riders}:geo";
    private static final String BEAT = "tomato:location:{riders}:heartbeat";
    private static final String POINT = "{\"lat\":23.3441,\"lng\":85.3096}";
    @Autowired StringRedisTemplate store;
    @Autowired LocationService locations;

    @BeforeEach
    void resetIndexes() {
        store.delete(List.of(GEO, BEAT));
    }

    private JsonNode actors(int riders) {
        return post("/api/eval/actors", """
                {"riders":%d,"customers":1,"restaurants":1,"near":{"lat":23,"lng":85},"rider_capacity":2}
                """.formatted(riders), 200);
    }

    private UUID id(JsonNode actor) {
        return UUID.fromString(actor.get("id").asText());
    }

    private JsonNode send(UUID rider, String token, String body, int status) {
        var headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (token != null) headers.setBearerAuth(token);
        return check(http.postForEntity("/api/riders/" + rider + "/location",
                new HttpEntity<>(body, headers), JsonNode.class), status);
    }

    private JsonNode ping(JsonNode actor, String body) {
        return send(id(actor), actor.get("token").asText(), body, 200);
    }

    @Test
    void seedIsOfflineAndCoordinatesMoveWithHeartbeat() {
        var actor = actors(1).at("/riders/0");
        UUID id = id(actor);
        assertThat(locations.getCurrentLocation(id)).isEmpty();
        var response = ping(actor, POINT);
        assertThat(response.get("rider_id").asText()).isEqualTo(id.toString());
        assertThat(response.get("online").asBoolean()).isTrue();
        assertThat(response.get("lat").asDouble()).isEqualTo(23.3441);
        assertThat(response.get("lng").asDouble()).isEqualTo(85.3096);
        var first = locations.getCurrentLocation(id).orElseThrow();
        assertThat(first.lat()).isCloseTo(23.3441, within(0.00001));
        assertThat(first.lng()).isCloseTo(85.3096, within(0.00001));
        assertThat(first.lastSeen()).isEqualTo(Instant.parse(response.get("last_seen").asText()));
        assertThat(first.online()).isTrue();
        ping(actor, "{\"lat\":24,\"lng\":120,\"last_seen\":9999999999999,\"rider_id\":\"ignored\"}");
        var moved = locations.getCurrentLocation(id).orElseThrow();
        assertThat(moved.lng()).isCloseTo(120.0, within(0.00001));
        assertThat(moved.lastSeen()).isBetween(first.lastSeen(), first.lastSeen().plusSeconds(10));
        assertThat(store.opsForZSet().size(GEO)).isOne();
        assertThat(store.opsForZSet().size(BEAT)).isOne();
        assertThat(get("/v3/api-docs", null, 200).get("paths").has("/api/riders/{id}/location")).isTrue();
    }

    @Test
    void checksRoleOwnershipThenPersistentProfile() {
        var batch = actors(2);
        UUID id = id(batch.at("/riders/0"));
        send(id, null, POINT, 401);
        send(id, "bad.jwt.value", POINT, 401);
        for (String path : List.of("/customers/0", "/restaurants/0", "/riders/1")) {
            send(id, batch.at(path + "/token").asText(), POINT, 403);
        }
        String token = batch.at("/riders/0/token").asText();
        send(UUID.randomUUID(), token, POINT, 403);
        sql.update("delete from riders where id=?", id);
        send(id, token, POINT, 404);
        assertThat(store.hasKey(GEO)).isFalse();
    }

    @Test
    void rejectsMalformedCoordinatesAndAcceptsRedisBounds() {
        var rider = actors(1).at("/riders/0");
        for (String bad : List.of("{", "{}", "{\"lat\":0}", "{\"lng\":1}", POINT.replace("85.3096", "181"))) {
            send(id(rider), rider.get("token").asText(), bad, 400);
        }
        for (String invalid : List.of("null", "true", "\"23\"", "\"abc\"", "NaN", "Infinity", "-Infinity",
                "1e400", "85.051128781", "-85.051128781")) {
            send(id(rider), rider.get("token").asText(), POINT.replace("23.3441", invalid), 400);
        }
        assertThat(store.hasKey(GEO)).isFalse();
        ping(rider, "{\"lat\":-85.05112878,\"lng\":-180}");
        ping(rider, "{\"lat\":85.05112878,\"lng\":180}");
    }

    @Test
    void wrongHeartbeatKeyTypeFailsClosedBeforeGeoWrite() {
        var rider = actors(1).at("/riders/0");
        store.opsForValue().set(BEAT, "unexpected");
        send(id(rider), rider.get("token").asText(), POINT, 503);
        assertThat(store.hasKey(GEO)).isFalse();
        assertThat(store.opsForValue().get(BEAT)).isEqualTo("unexpected");
    }

    @Autowired LocationCleanup cleanup;

    @Test
    void staleBeforeCleanupThenReturns() {
        var actor = actors(1).at("/riders/0");
        var id = id(actor);
        var seen = Instant.parse(ping(actor, POINT).get("last_seen").asText());
        store.opsForZSet().add(BEAT, id.toString(), seen.minusSeconds(60).toEpochMilli());
        assertThat(locations.getCurrentLocation(id).orElseThrow().online()).isFalse();
        assertThat(cleanup.removeStale()).isOne();
        assertThat(cleanup.removeStale()).isZero();
        assertThat(store.opsForZSet().score(GEO, id.toString())).isNull();
        assertThat(store.opsForZSet().score(BEAT, id.toString())).isNull();
        ping(actor, POINT);
        assertThat(locations.getCurrentLocation(id).orElseThrow().online()).isTrue();
        store.opsForZSet().remove(BEAT, id.toString());
        assertThat(locations.getCurrentLocation(id)).isEmpty();
    }

    @Test
    void cleanupIsBounded() {
        for (int i = 0; i < 260; i++) store.opsForZSet().add(BEAT, UUID.randomUUID().toString(), 1);
        assertThat(cleanup.removeStale()).isEqualTo(256);
        assertThat(cleanup.removeStale()).isEqualTo(4);
    }

    @Test
    void concurrentRefreshAndCleanersKeepLastCompletePing() throws Exception {
        var actor = actors(1).at("/riders/0");
        UUID id = id(actor);
        ping(actor, POINT);
        store.opsForZSet().add(BEAT, id.toString(), 1);
        var gate = new CyclicBarrier(10);
        var pool = Executors.newFixedThreadPool(10);
        try {
            var writes = new ArrayList<Future<JsonNode>>();
            for (int i = 0; i < 8; i++) {
                String json = POINT.replace("23.3441", Integer.toString(20 + i));
                writes.add(pool.submit(() -> {
                    gate.await(10, TimeUnit.SECONDS);
                    return ping(actor, json);
                }));
            }
            var sweeps = new ArrayList<Future<Long>>();
            for (int i = 0; i < 2; i++) {
                sweeps.add(pool.submit(() -> {
                    gate.await(10, TimeUnit.SECONDS);
                    return cleanup.removeStale();
                }));
            }
            var replies = new ArrayList<JsonNode>();
            for (var write : writes) replies.add(write.get(15, TimeUnit.SECONDS));
            for (var sweep : sweeps) sweep.get(15, TimeUnit.SECONDS);
            var last = locations.getCurrentLocation(id).orElseThrow();
            assertThat(last.online()).isTrue();
            assertThat(last.lastSeen()).isEqualTo(replies.stream()
                    .map(r -> Instant.parse(r.get("last_seen").asText())).max(Instant::compareTo).orElseThrow());
            assertThat(replies).anyMatch(r -> Instant.parse(r.get("last_seen").asText()).equals(last.lastSeen())
                    && Math.abs(r.get("lat").asDouble() - last.lat()) < 0.00001);
            assertThat(cleanup.removeStale()).isZero();
        } finally {
            pool.shutdownNow();
        }
    }
}
