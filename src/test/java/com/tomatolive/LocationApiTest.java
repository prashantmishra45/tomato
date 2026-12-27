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
        for (String bad : List.of("{", "{}", POINT + "{}", "{\"lat\":0}", "{\"lng\":1}", POINT.replace("85.3096", "181"))) {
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
    void pingIsMonotonicAcrossSmallBackwardClockStepAndRecoversFromFarFutureScore() {
        var actor = actors(1).at("/riders/0");
        UUID id = id(actor);
        var first = Instant.parse(ping(actor, POINT).get("last_seen").asText());

        // Simulate a small backward wall-clock jump (500 ms ahead in BEAT).
        var slightlyAhead = first.plusMillis(500);
        store.opsForZSet().add(BEAT, id.toString(), slightlyAhead.toEpochMilli());
        var clamped = ping(actor, "{\"lat\":24.0,\"lng\":85.3096}");
        assertThat(Instant.parse(clamped.get("last_seen").asText())).isEqualTo(slightlyAhead);
        assertThat(store.opsForZSet().score(BEAT, id.toString())).isEqualTo((double) slightlyAhead.toEpochMilli());
        assertThat(store.opsForGeo().position(GEO, id.toString()).getFirst().getY()).isCloseTo(24.0, within(0.00001));

        // A far-future corrupt score (> 5 s ahead) must NOT stick permanently.
        var farFuture = first.plusSeconds(60);
        store.opsForZSet().add(BEAT, id.toString(), farFuture.toEpochMilli());
        var recovered = ping(actor, "{\"lat\":25.0,\"lng\":85.3096}");
        var recoveredSeen = Instant.parse(recovered.get("last_seen").asText());
        assertThat(recoveredSeen).isBefore(farFuture);
        assertThat(recoveredSeen).isAfterOrEqualTo(first);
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

    @Autowired RiderDiscovery discovery;

    @Test
    void filtersBeforeLimitingAndUsesStableTies() {
        var riders = actors(8).get("riders");
        for (int i = 0; i < 8; i++) {
            double lat = switch (i) {
                case 4, 5 -> 23.01;
                case 6 -> 23.02;
                case 7 -> 24;
                default -> 23.001;
            };
            ping(riders.get(i), "{\"lat\":" + lat + ",\"lng\":85}");
        }
        store.opsForZSet().add(BEAT, id(riders.get(0)).toString(), 1);
        store.opsForZSet().remove(BEAT, id(riders.get(1)).toString());
        sql.update("update riders set active_assignments=capacity where id=?", id(riders.get(2)));
        sql.update("delete from riders where id=?", id(riders.get(3)));
        sql.update("update riders set active_assignments=1 where id=?", id(riders.get(6)));

        var eligible = discovery.findEligibleRiders(23, 85, 10);
        var ties = List.of(id(riders.get(4)), id(riders.get(5))).stream()
                .sorted(Comparator.comparing(UUID::toString)).toList();
        assertThat(eligible).extracting(RiderCandidate::riderId)
                .containsExactly(ties.getFirst(), ties.getLast(), id(riders.get(6)));
        assertThat(eligible.getFirst().distanceKm()).isBetween(1.1, 1.12);
        assertThat(eligible.getLast().distanceKm()).isBetween(2.2, 2.24);
        assertThat(eligible.getLast().capacity()).isEqualTo(2);
        assertThat(eligible.getLast().activeAssignments()).isOne();
        assertThat(discovery.findEligibleRiders(23, 85, 5, 1)).containsExactly(eligible.getFirst());
        assertThat(discovery.findEligibleRiders(23, 85, 0.5, 10)).isEmpty();
    }

    @Test
    void rejectsUnindexablePickupAndInvalidSearchBounds() {
        assertThatIllegalArgumentException().isThrownBy(() -> discovery.findEligibleRiders(86, 0, 1));
        assertThatIllegalArgumentException().isThrownBy(() -> discovery.findEligibleRiders(0, -181, 1));
        assertThatIllegalArgumentException().isThrownBy(() -> discovery.findEligibleRiders(Double.NaN, 0, 1));
        for (double radius : new double[]{-1, 0, Double.NaN, Double.POSITIVE_INFINITY, 101}) {
            assertThatIllegalArgumentException().isThrownBy(() -> discovery.findEligibleRiders(0, 0, radius, 1));
        }
        for (int limit : new int[]{0, 501}) {
            assertThatIllegalArgumentException().isThrownBy(() -> discovery.findEligibleRiders(0, 0, limit));
        }
    }

    @Test
    void hundredEvaluatorRidersMoveAndKeepExactlyOneEntryEach() throws Exception {
        var riders = actors(100).get("riders");
        var pool = Executors.newFixedThreadPool(10);
        long start = System.nanoTime();
        try {
            for (int round = 0; round < 2; round++) {
                var calls = new ArrayList<Callable<JsonNode>>();
                for (int i = 0; i < 100; i++) {
                    var actor = riders.get(i);
                    String point = "{\"lat\":" + (23.0 + round * 0.01 + i * 0.0001) + ",\"lng\":85}";
                    calls.add(() -> ping(actor, point));
                }
                for (var future : pool.invokeAll(calls, 30, TimeUnit.SECONDS)) future.get();
            }
        } finally {
            pool.shutdownNow();
        }
        long elapsed = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
        assertThat(store.opsForZSet().size(GEO)).isEqualTo(100);
        assertThat(store.opsForZSet().size(BEAT)).isEqualTo(100);
        var found = discovery.findEligibleRiders(23, 85, 100);
        assertThat(found).hasSize(100);
        for (int i = 0; i < 100; i++) {
            assertThat(found.get(i).riderId()).isEqualTo(id(riders.get(i)));
            assertThat(found.get(i).latitude()).isCloseTo(23.01 + i * 0.0001, within(0.00001));
        }
        System.out.printf("Location workload: 100 riders, 200 HTTP pings, 10 threads, %d ms%n", elapsed);
    }
}
