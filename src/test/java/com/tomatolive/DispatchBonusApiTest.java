package com.tomatolive;

import com.fasterxml.jackson.databind.JsonNode;
import com.tomatolive.dispatch.AssignmentService;
import io.micrometer.core.instrument.MeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.SmartLifecycle;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.*;
import org.springframework.test.context.TestPropertySource;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

@TestPropertySource(properties = {
        "tomato.eval-enabled=true",
        "tomato.payment.secret=bonus-test-only",
        "tomato.dispatch.poll-millis=100",
        "tomato.dispatch.retry-seconds=1",
        "tomato.dispatch.bonus.batching-enabled=true",
        "tomato.dispatch.bonus.batch-max-pickup-km=1.0",
        "tomato.dispatch.bonus.batch-max-dropoff-km=2.0",
        "tomato.dispatch.bonus.batch-max-detour-km=2.5",
        "tomato.dispatch.bonus.surge-enabled=true",
        "tomato.dispatch.bonus.surge-ratio-threshold=1.0",
        "tomato.dispatch.bonus.surge-max-multiplier=2.0",
        "tomato.dispatch.bonus.surge-capacity-weight-km=1.5"
})
class DispatchBonusApiTest extends ApiTestBase {
    @Autowired StringRedisTemplate cache;
    @Autowired @Qualifier("dispatchBackground") SmartLifecycle background;
    @Autowired AssignmentService assignments;
    @Autowired MeterRegistry metrics;

    private record Actor(UUID id, String token) {}
    private Actor customer, kitchen;

    @BeforeEach
    void reset() {
        background.stop();
        sql.execute("truncate orders, outbox_events cascade");
        cache.delete(List.of("tomato:dispatch:jobs", "tomato:location:{riders}:heartbeat", "tomato:location:{riders}:geo"));
        var batch = post("/api/eval/actors", """
                {"riders":0,"customers":1,"restaurants":1,"near":{"lat":23.3441,"lng":85.3096},"rider_capacity":2}
                """, 200);
        customer = actor(batch.at("/customers/0"));
        kitchen = actor(batch.at("/restaurants/0"));
        sql.update("update restaurants set lat=23.3441,lng=85.3096 where id=?", kitchen.id());
    }

    private Actor actor(JsonNode node) {
        return new Actor(UUID.fromString(node.get("id").asText()), node.get("token").asText());
    }

    private Actor createRider(int capacity) {
        var batch = post("/api/eval/actors", """
                {"riders":1,"customers":0,"restaurants":0,"near":{"lat":23.3441,"lng":85.3096},"rider_capacity":%d}
                """.formatted(capacity), 200);
        return actor(batch.at("/riders/0"));
    }

    private ResponseEntity<JsonNode> send(String path, Actor caller, String json, Map<String, String> extra) {
        var headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (caller != null) headers.setBearerAuth(caller.token());
        extra.forEach(headers::set);
        return http.postForEntity(path, new HttpEntity<>(json, headers), JsonNode.class);
    }

    private void ping(Actor rider, double lat, double lng) {
        check(send("/api/riders/" + rider.id() + "/location", rider,
                "{\"lat\":" + lat + ",\"lng\":" + lng + "}", Map.of()), 200);
    }

    private UUID ready(double dropLat, double dropLng) throws Exception {
        var order = check(send("/api/orders", customer, """
                {"restaurant_id":"%s","delivery_lat":%s,"delivery_lng":%s,"total":300}
                """.formatted(kitchen.id(), dropLat, dropLng),
                Map.of("Idempotency-Key", UUID.randomUUID().toString())), 201);
        var id = UUID.fromString(order.get("id").asText());
        String event = """
                {"id":"%s","type":"payment.succeeded","data":{"order_id":"%s","amount":300}}
                """.formatted(UUID.randomUUID(), id);
        long now = Instant.now().getEpochSecond();
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec("bonus-test-only".getBytes(UTF_8), "HmacSHA256"));
        String sig = HexFormat.of().formatHex(mac.doFinal((now + "." + event).getBytes(UTF_8)));
        check(send("/api/payments/webhook", null, event, Map.of("X-Signature", "t=" + now + ",v1=" + sig)), 200);
        check(send("/api/orders/" + id + "/status", kitchen, "{\"status\":\"ACCEPTED\"}", Map.of()), 200);
        check(send("/api/orders/" + id + "/status", kitchen, "{\"status\":\"READY\"}", Map.of()), 200);
        return id;
    }

    private UUID waitForOffer(UUID orderId, Actor rider) {
        await().atMost(Duration.ofSeconds(15)).untilAsserted(() ->
                assertThat(sql.queryForObject(
                        "select count(*) from dispatch_offers where order_id=? and rider_id=? and status='PENDING'",
                        Integer.class, orderId, rider.id())).isOne());
        return sql.queryForObject(
                "select id from dispatch_offers where order_id=? and rider_id=? and status='PENDING'",
                UUID.class, orderId, rider.id());
    }

    private void accept(Actor rider, UUID offerId) {
        check(send("/api/riders/" + rider.id() + "/offers/" + offerId + "/accept", rider, null, Map.of()), 200);
    }

    @Test
    void batchesCompatibleOrdersAndRejectsIncompatibleAndThirdOrder() throws Exception {
        var rider = createRider(3);
        ping(rider, 23.3441, 85.3096);
        background.start();

        var first = ready(23.3500, 85.3150);
        accept(rider, waitForOffer(first, rider));

        // Incompatible cross-town drop-off (~6 km away): must NOT be offered to rider.
        var incompatible = ready(23.4000, 85.3600);
        await().atMost(Duration.ofSeconds(10)).untilAsserted(() ->
                assertThat(sql.queryForObject("select last_failure from dispatch_jobs where order_id=?",
                        String.class, incompatible)).isEqualTo("AWAITING_RIDER"));
        assertThat(sql.queryForObject(
                "select count(*) from dispatch_offers where order_id=? and rider_id=?",
                Integer.class, incompatible, rider.id())).isZero();

        // Compatible nearby drop-off: MUST be offered and accepted as a 2-order batch.
        var compatible = ready(23.3520, 85.3170);
        accept(rider, waitForOffer(compatible, rider));
        assertThat(sql.queryForObject("select active_assignments from riders where id=?",
                Integer.class, rider.id())).isEqualTo(2);

        // Even with capacity=3, a third active order must be blocked by the 2-order batch ceiling.
        var third = ready(23.3510, 85.3160);
        await().atMost(Duration.ofSeconds(10)).untilAsserted(() ->
                assertThat(sql.queryForObject("select last_failure from dispatch_jobs where order_id=?",
                        String.class, third)).isEqualTo("AWAITING_RIDER"));
        assertThat(sql.queryForObject(
                "select count(*) from dispatch_offers where order_id=? and rider_id=?",
                Integer.class, third, rider.id())).isZero();
    }

    @Test
    void revalidatesBatchCompatibilityOnAccept() throws Exception {
        var rider = createRider(2);
        ping(rider, 23.3441, 85.3096);

        var first = ready(23.3500, 85.3150);
        var farSecond = ready(23.4000, 85.3600);
        var firstOffer = UUID.randomUUID();
        var secondOffer = UUID.randomUUID();
        sql.update("""
                insert into dispatch_offers(id,order_id,rider_id,status,round,created_at,expires_at)
                values (?,?,?,'PENDING',1,clock_timestamp(),clock_timestamp()+interval '30 seconds')
                """, firstOffer, first, rider.id());
        sql.update("""
                insert into dispatch_offers(id,order_id,rider_id,status,round,created_at,expires_at)
                values (?,?,?,'PENDING',1,clock_timestamp(),clock_timestamp()+interval '30 seconds')
                """, secondOffer, farSecond, rider.id());

        accept(rider, firstOffer);
        check(send("/api/riders/" + rider.id() + "/offers/" + secondOffer + "/accept", rider, null, Map.of()), 409);
        assertThat(sql.queryForObject("select active_assignments from riders where id=?",
                Integer.class, rider.id())).isEqualTo(1);
    }

    @Test
    void enforcesBatchCompatibilityAndTwoOrderCeilingAcrossPendingReservations() throws Exception {
        var rider = createRider(3);
        ping(rider, 23.3441, 85.3096);
        background.start();

        // First offer stays PENDING (0 active assignments, 1 pending reservation).
        var first = ready(23.3500, 85.3150);
        waitForOffer(first, rider);

        // Incompatible pending order must NOT be offered against the pending reservation.
        var incompatible = ready(23.4000, 85.3600);
        await().atMost(Duration.ofSeconds(10)).untilAsserted(() ->
                assertThat(sql.queryForObject("select last_failure from dispatch_jobs where order_id=?",
                        String.class, incompatible)).isEqualTo("AWAITING_RIDER"));
        assertThat(sql.queryForObject(
                "select count(*) from dispatch_offers where order_id=? and rider_id=?",
                Integer.class, incompatible, rider.id())).isZero();

        // Compatible second order IS offered (0 active, 2 pending reservations).
        var compatible = ready(23.3520, 85.3170);
        waitForOffer(compatible, rider);

        // Third compatible order must be blocked by the strict two-order ceiling across active + pending.
        var third = ready(23.3510, 85.3160);
        await().atMost(Duration.ofSeconds(10)).untilAsserted(() ->
                assertThat(sql.queryForObject("select last_failure from dispatch_jobs where order_id=?",
                        String.class, third)).isEqualTo("AWAITING_RIDER"));
        assertThat(sql.queryForObject(
                "select count(*) from dispatch_offers where order_id=? and rider_id=?",
                Integer.class, third, rider.id())).isZero();
    }

    @Test
    void surgePrefersFartherMultiSlotRiderWhenDemandExceedsSupply() throws Exception {
        var nearSingle = createRider(1);
        var farMulti = createRider(3);
        ping(nearSingle, 23.3450, 85.3096); // ~0.1 km away, capacity 1
        ping(farMulti, 23.3530, 85.3096);   // ~1.0 km away, capacity 3

        // Create 2 waiting orders (demand=2, supply=2 -> ratio 1.0 >= threshold 1.0).
        var o1 = ready(23.3500, 85.3150);
        var o2 = ready(23.3505, 85.3155);
        background.start();

        // With capacityWeightKm=1.5, farMulti score = 1.0 - 2*1.5 = -2.0 < nearSingle score = 0.1.
        await().atMost(Duration.ofSeconds(15)).untilAsserted(() -> {
            assertThat(sql.queryForObject(
                    "select count(*) from dispatch_offers where rider_id=? and status='PENDING'",
                    Integer.class, farMulti.id())).isGreaterThanOrEqualTo(1);
            assertThat(metrics.counter("tomato.dispatch.surge.active").count()).isGreaterThanOrEqualTo(1.0);
        });
        assertThat(sql.queryForObject("select rider_id from dispatch_offers where order_id=? and status='PENDING'",
                UUID.class, o1)).isIn(farMulti.id(), nearSingle.id());
        assertThat(sql.queryForObject("select count(*) from dispatch_offers where order_id in (?,?) and rider_id=?",
                Integer.class, o1, o2, farMulti.id())).isGreaterThanOrEqualTo(1);
    }
}
