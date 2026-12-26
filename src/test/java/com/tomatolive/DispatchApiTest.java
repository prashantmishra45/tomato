package com.tomatolive;

import com.fasterxml.jackson.databind.JsonNode;
import com.tomatolive.dispatch.AssignmentService;
import org.springframework.context.ApplicationContext;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.Duration;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.SmartLifecycle;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.*;
import org.springframework.test.context.TestPropertySource;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.IntFunction;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

@TestPropertySource(properties = {"tomato.eval-enabled=true", "tomato.payment.secret=dispatch-test-only",
        "tomato.dispatch.poll-millis=100", "tomato.dispatch.retry-seconds=1"})
class DispatchApiTest extends ApiTestBase {
    private static final String STREAM = "tomato:dispatch:jobs";
    private static final String BEAT = "tomato:location:{riders}:heartbeat";
    @Autowired StringRedisTemplate cache;
    @Autowired @org.springframework.beans.factory.annotation.Qualifier("dispatchBackground") SmartLifecycle background;
    @Autowired AssignmentService assignments;
    @Autowired ApplicationContext context;
    @Autowired TransactionTemplate transaction;
    private Actor customer, kitchen, near, far;
    private record Actor(UUID id, String token) {}

    @BeforeEach
    void setup() {
        background.stop();
        sql.execute("truncate orders, outbox_events cascade");
        cache.delete(List.of(STREAM, BEAT, "tomato:location:{riders}:geo"));
        var batch = post("/api/eval/actors", """
                {"riders":2,"customers":1,"restaurants":1,"near":{"lat":23,"lng":85},"rider_capacity":1}
                """, 200);
        customer = actor(batch.at("/customers/0"));
        kitchen = actor(batch.at("/restaurants/0"));
        near = actor(batch.at("/riders/0"));
        far = actor(batch.at("/riders/1"));
        sql.update("update restaurants set lat=23,lng=85 where id=?", kitchen.id());
    }

    private Actor actor(JsonNode node) {
        return new Actor(UUID.fromString(node.get("id").asText()), node.get("token").asText());
    }

    private ResponseEntity<JsonNode> send(String path, Actor caller, String json, Map<String,String> extra) {
        var headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (caller != null) headers.setBearerAuth(caller.token());
        extra.forEach(headers::set);
        return http.postForEntity(path, new HttpEntity<>(json, headers), JsonNode.class);
    }

    private void ping(Actor rider, double latitude) {
        check(send("/api/riders/" + rider.id() + "/location", rider,
                "{\"lat\":" + latitude + ",\"lng\":85}", Map.of()), 200);
    }

    private UUID ready() throws Exception {
        var order = check(send("/api/orders", customer,
                """
                {"restaurant_id":"%s","delivery_lat":23,"delivery_lng":85,"total":500}
                """.formatted(kitchen.id()), Map.of("Idempotency-Key", UUID.randomUUID().toString())), 201);
        var id = UUID.fromString(order.get("id").asText());
        String event = """
                {"id":"%s","type":"payment.succeeded","data":{"order_id":"%s","amount":500}}
                """.formatted(UUID.randomUUID(), id);
        long now = Instant.now().getEpochSecond();
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec("dispatch-test-only".getBytes(UTF_8), "HmacSHA256"));
        String signature = HexFormat.of().formatHex(mac.doFinal((now + "." + event).getBytes(UTF_8)));
        check(send("/api/payments/webhook", null, event, Map.of("X-Signature", "t=" + now + ",v1=" + signature)), 200);
        check(change(id, kitchen, "ACCEPTED"), 200);
        check(change(id, kitchen, "READY"), 200);
        return id;
    }

    private ResponseEntity<JsonNode> change(UUID order, Actor actor, String state) {
        return send("/api/orders/" + order + "/status", actor, "{\"status\":\"" + state + "\"}", Map.of());
    }

    private ResponseEntity<JsonNode> accept(Actor rider, UUID offer) {
        return send("/api/riders/" + rider.id() + "/offers/" + offer + "/accept", rider, null, Map.of());
    }

    private UUID offer(UUID order, Actor rider) {
        await().atMost(java.time.Duration.ofSeconds(15)).untilAsserted(() -> assertThat(
                count("dispatch_offers where order_id=? and rider_id=? and status='PENDING'", order, rider.id())).isOne());
        return sql.queryForObject("select id from dispatch_offers where order_id=? and rider_id=? and status='PENDING'",
                UUID.class, order, rider.id());
    }

    private int count(String expression, Object... args) {
        return sql.queryForObject("select count(*) from " + expression, Integer.class, args);
    }

    private List<ResponseEntity<JsonNode>> race(int size, IntFunction<ResponseEntity<JsonNode>> action) throws Exception {
        var gate = new CyclicBarrier(size);
        var pool = Executors.newFixedThreadPool(size);
        try {
            var tasks = new ArrayList<Future<ResponseEntity<JsonNode>>>();
            for (int i = 0; i < size; i++) {
                int index = i;
                tasks.add(pool.submit(() -> {
                    gate.await(8, TimeUnit.SECONDS);
                    return action.apply(index);
                }));
            }
            var results = new ArrayList<ResponseEntity<JsonNode>>();
            for (var task : tasks) results.add(task.get(12, TimeUnit.SECONDS));
            return results;
        } finally { pool.shutdownNow(); }
    }

    @Test
    void duplicateDeliveryAndConcurrentAcceptanceAndDeliveryKeepOneAssignment() throws Exception {
        ping(near, 23.001);
        ping(far, 23.01);
        UUID first = ready(), second = ready();
        assertThat(count("outbox_events where published_at is null")).isEqualTo(2);
        assertThat(count("dispatch_offers")).isZero();
        for (int i = 0; i < 6; i++) cache.opsForStream().add(STREAM,
                Map.of("order_id", first.toString(), "event_id", UUID.randomUUID().toString(), "event_type", "ORDER_READY"));
        background.start();
        await().atMost(java.time.Duration.ofSeconds(15)).untilAsserted(() ->
                assertThat(count("dispatch_offers where status='PENDING'")).isEqualTo(2));
        UUID chosenOrder = sql.queryForObject("select order_id from dispatch_offers where rider_id=?", UUID.class, near.id());
        UUID offer = offer(chosenOrder, near);
        UUID other = chosenOrder.equals(first) ? second : first;
        offer(other, far);
        assertThat(get("/api/riders/" + near.id() + "/offers", near.token(), 200).at("/offers/0/offer_id").asText())
                .isEqualTo(offer.toString());
        get("/api/riders/" + near.id() + "/offers", far.token(), 403);
        check(accept(far, offer), 403);
        for (var response : race(8, i -> accept(near, offer))) {
            assertThat(check(response, 200).get("offer_id").asText()).isEqualTo(offer.toString());
        }
        assertThat(count("assignments where order_id=?", chosenOrder)).isOne();
        assertThat(count("riders where id=? and active_assignments=1", near.id())).isOne();
        assertThat(get("/api/orders/" + chosenOrder, near.token(), 200).get("rider_id").asText())
                .isEqualTo(near.id().toString());
        get("/api/orders/" + chosenOrder, far.token(), 403);
        check(change(chosenOrder, kitchen, "PICKED_UP"), 403);
        check(change(chosenOrder, near, "PICKED_UP"), 200);
        var results = race(6, i -> change(chosenOrder, near, "DELIVERED"));
        assertThat(results.stream().filter(r -> r.getStatusCode().value() == 200).count()).isOne();
        assertThat(results.stream().filter(r -> r.getStatusCode().value() == 409).count()).isEqualTo(5);
        assertThat(count("riders where id=? and active_assignments=0", near.id())).isOne();
        assertThat(count("assignments where order_id=? and released_at is not null", chosenOrder)).isOne();
    }

    @Test
    void streamLossAndExpiredOfferRecoverWithNextRider() throws Exception {
        ping(near, 23.001);
        ping(far, 23.01);
        UUID order = ready();
        sql.update("update outbox_events set published_at=clock_timestamp() where aggregate_id=?", order);
        sql.update("update dispatch_jobs set next_publish=clock_timestamp() where order_id=?", order);
        background.start();
        UUID first = offer(order, near);
        assertThat(count("dispatch_offers where id=? and expires_at-created_at=interval '30 seconds'", first)).isOne();
        background.stop();
        sql.update("""
                update dispatch_offers set created_at=clock_timestamp()-interval '30 seconds', expires_at=clock_timestamp()
                where id=?
                """, first);
        check(accept(near, first), 409);
        assertThat(get("/api/riders/" + near.id() + "/offers", near.token(), 200).get("offers")).isEmpty();
        background.start();
        UUID second = offer(order, far);
        assertThat(count("dispatch_offers where id=? and status='EXPIRED'", first)).isOne();
        check(accept(far, second), 200);
    }

    @Test
    void expirationCompetesWithAcceptanceAndReleaseWakesWaitingWork() throws Exception {
        ping(near, 23.001);
        UUID first = ready();
        background.start();
        UUID old = offer(first, near);
        background.stop();
        sql.update("""
                update dispatch_offers set created_at=clock_timestamp()-interval '30 seconds',
                expires_at=clock_timestamp() where id=?
                """, old);
        var outcome = race(2, i -> {
            if (i == 0) background.start();
            return accept(near, old);
        });
        for (var response : outcome) check(response, 409);
        await().atMost(java.time.Duration.ofSeconds(8)).untilAsserted(() ->
                assertThat(count("dispatch_offers where id=? and status='EXPIRED'", old)).isOne());
        assertThat(count("assignments where order_id=?", first)).isZero();
        UUID replacement = offer(first, near);
        check(accept(near, replacement), 200);
        UUID waiting = ready();
        await().atMost(java.time.Duration.ofSeconds(8)).untilAsserted(() ->
                assertThat(count("dispatch_jobs where order_id=? and last_failure='AWAITING_RIDER'", waiting)).isOne());
        check(change(first, near, "PICKED_UP"), 200);
        check(change(first, near, "DELIVERED"), 200);
        check(accept(near, offer(waiting, near)), 200);
        assertThat(count("riders where id=? and active_assignments=1", near.id())).isOne();
        assertThat(count("assignments where rider_id=? and released_at is null", near.id())).isOne();
    }

    @Test
    void acceptanceCommitsBeforeWaitingExpiryCanChangeOffer() throws Exception {
        UUID order = readyWithPausedDispatch();
        UUID offerId = offer(order, near);
        setDeadline(offerId, 5);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            Future<?> expiry = transaction.execute(status -> {
                int owner = backendPid();
                assignments.accept(near.id(), offerId);
                var waiting = executor.submit(() -> expire(offerId));
                awaitBlockedBy(owner);
                awaitDeadline(offerId);
                return waiting;
            });
            expiry.get(10, TimeUnit.SECONDS);
        }
        assertThat(count("assignments where order_id=?", order)).isOne();
        assertThat(count("""
                assignments a join dispatch_offers o on o.id=a.offer_id
                where a.order_id=? and o.id=? and o.status='ACCEPTED'
                and o.accepted_at<o.expires_at and a.assigned_at=o.accepted_at
                """, order, offerId)).isOne();
        assertThat(count("riders where id=? and active_assignments=1", near.id())).isOne();
        check(accept(near, offerId), 200);
        assertThat(count("riders where id=? and active_assignments=1", near.id())).isOne();
    }

    @Test
    void expiryCommitsBeforeWaitingAcceptanceCanAssign() throws Exception {
        UUID order = readyWithPausedDispatch();
        UUID offerId = offer(order, near);
        sql.update("""
                update dispatch_offers set created_at=clock_timestamp()-interval '30 seconds',
                expires_at=clock_timestamp() where id=?
                """, offerId);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var acceptance = transaction.execute(status -> {
                int owner = backendPid();
                expire(offerId);
                var waiting = executor.submit(() -> accept(near, offerId));
                awaitBlockedBy(owner);
                return waiting;
            });
            check(acceptance.get(10, TimeUnit.SECONDS), 409);
        }
        assertUnassigned(order, offerId, "EXPIRED");
    }

    @Test
    void acceptanceBlockedOnOrderRowCannotCrossDeadline() throws Exception {
        UUID order = readyWithPausedDispatch();
        UUID offerId = offer(order, near);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var acceptance = transaction.execute(status -> {
                sql.queryForObject("select id from orders where id=? for update", UUID.class, order);
                int owner = backendPid();
                var waiting = executor.submit(() -> accept(near, offerId));
                awaitBlockedBy(owner);
                assertThat(count("dispatch_offers where id=? and expires_at>clock_timestamp()", offerId)).isOne();
                setDeadline(offerId, 1);
                // Read the new deadline through the transaction that holds the order lock.
                awaitDeadlineOnOwnerThread(offerId);
                return waiting;
            });
            check(acceptance.get(10, TimeUnit.SECONDS), 409);
        }
        assertUnassigned(order, offerId, "PENDING");
    }

    private UUID readyWithPausedDispatch() throws Exception {
        ping(near, 23.001);
        UUID order = ready();
        background.start();
        offer(order, near);
        background.stop();
        return order;
    }

    private void expire(UUID offerId) {
        ReflectionTestUtils.invokeMethod(context.getBean("dispatchProcessor"), "expire", offerId);
    }

    private void setDeadline(UUID offerId, int seconds) {
        sql.update("""
                update dispatch_offers set expires_at=clock_timestamp()+?*interval '1 second' where id=?
                """, seconds, offerId);
    }

    private int backendPid() {
        return sql.queryForObject("select pg_backend_pid()", Integer.class);
    }

    private void awaitBlockedBy(int owner) {
        await().atMost(Duration.ofSeconds(8)).untilAsserted(() -> assertThat(
                count("pg_stat_activity where ?=any(pg_blocking_pids(pid))", owner)).isOne());
    }

    private void awaitDeadline(UUID offerId) {
        await().atMost(Duration.ofSeconds(8)).untilAsserted(() -> assertThat(
                count("dispatch_offers where id=? and expires_at<=clock_timestamp()", offerId)).isOne());
    }

    private void awaitDeadlineOnOwnerThread(UUID offerId) {
        await().pollInSameThread().atMost(Duration.ofSeconds(8)).untilAsserted(() -> assertThat(
                count("dispatch_offers where id=? and expires_at<=clock_timestamp()", offerId)).isOne());
    }

    private void assertUnassigned(UUID order, UUID offerId, String state) {
        assertThat(count("assignments where order_id=?", order)).isZero();
        assertThat(count("dispatch_offers where id=? and status=? and accepted_at is null", offerId, state)).isOne();
        assertThat(count("riders where id=? and active_assignments=0", near.id())).isOne();
    }

    @Test
    void abandonedPendingMessageIsReclaimed() throws Exception {
        ping(near, 23.001);
        UUID order = ready();
        sql.update("update outbox_events set published_at=clock_timestamp() where aggregate_id=?", order);
        sql.update("update dispatch_jobs set next_publish=clock_timestamp()+interval '1 hour' where order_id=?", order);
        redis.execInContainer("redis-cli", "XGROUP", "CREATE", STREAM, "tomato-dispatch-workers", "0", "MKSTREAM");
        var id = cache.opsForStream().add(STREAM,
                Map.of("order_id", order.toString(), "event_id", order.toString(), "event_type", "ORDER_READY"));
        redis.execInContainer("redis-cli", "XREADGROUP", "GROUP", "tomato-dispatch-workers", "old",
                "STREAMS", STREAM, ">");
        redis.execInContainer("redis-cli", "XCLAIM", STREAM, "tomato-dispatch-workers", "old",
                "0", id.getValue(), "IDLE", "65000");
        assertThat(cache.opsForStream().size(STREAM)).isOne();
        background.start();
        offer(order, near);
        await().atMost(java.time.Duration.ofSeconds(5)).untilAsserted(() ->
                assertThat(cache.opsForStream().size(STREAM)).isZero());
    }

    @Test
    void invalidPickupFailsPermanentlyAndAssignmentFailureRollsBack() throws Exception {
        ping(near, 23.001);
        sql.update("update restaurants set lat=86 where id=?", kitchen.id());
        UUID invalid = ready();
        sql.update("update restaurants set lat=23 where id=?", kitchen.id());
        UUID valid = ready();
        background.start();
        UUID offer = offer(valid, near);
        await().atMost(java.time.Duration.ofSeconds(5)).untilAsserted(() ->
                assertThat(count("dispatch_jobs where order_id=? and state='FAILED' and last_failure='PICKUP_OUTSIDE_GEO'", invalid)).isOne());
        sql.execute("alter table assignments add constraint reject_test_assignment check(order_id <> '" + valid + "')");
        try {
            check(accept(near, offer), 500);
        } finally {
            sql.execute("alter table assignments drop constraint reject_test_assignment");
        }
        assertThat(count("dispatch_offers where id=? and status='PENDING'", offer)).isOne();
        assertThat(count("riders where id=? and active_assignments=0", near.id())).isOne();
        check(accept(near, offer), 200);
    }

    @Test
    void unavailableTransportAndOfflineAcceptanceFailSafely() throws Exception {
        UUID order = ready();
        cache.opsForValue().set(STREAM, "wrong-type");
        background.start();
        await().during(java.time.Duration.ofMillis(500)).atMost(java.time.Duration.ofSeconds(3)).untilAsserted(() ->
                assertThat(count("outbox_events where aggregate_id=? and published_at is null", order)).isOne());
        cache.delete(STREAM);
        await().atMost(java.time.Duration.ofSeconds(10)).untilAsserted(() ->
                assertThat(count("dispatch_jobs where order_id=? and last_failure='AWAITING_RIDER'", order)).isOne());
        ping(near, 23.001);
        UUID offer = offer(order, near);
        cache.opsForZSet().add(BEAT, near.id().toString(), 1);
        check(accept(near, offer), 409);
        cache.delete(BEAT);
        cache.opsForValue().set(BEAT, "wrong-type");
        check(accept(near, offer), 503);
        assertThat(count("assignments where order_id=?", order)).isZero();
        assertThat(count("riders where id=? and active_assignments=0", near.id())).isOne();
    }
}
