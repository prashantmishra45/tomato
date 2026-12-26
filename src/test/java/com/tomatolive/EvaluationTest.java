package com.tomatolive;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;

import static org.assertj.core.api.Assertions.assertThat;

@TestPropertySource(properties = "tomato.eval-enabled=true")
class EvaluationTest extends ApiTestBase {
    private static final String PATH = "/api/eval/actors";
    private static final String BATCH = """
            {"riders":100,"restaurants":5,"customers":20,"near":{"lat":23.3441,"lng":85.3096},"rider_capacity":2}
            """;

    @Test
    void createsRealActorsAndUsableTokens() {
        var batch = post(PATH, BATCH, 200);
        assertThat(batch.size()).isEqualTo(3);
        assertThat(batch.get("riders").size()).isEqualTo(100);
        assertThat(batch.get("restaurants").size()).isEqualTo(5);
        assertThat(batch.get("customers").size()).isEqualTo(20);
        var ids = new HashSet<String>();
        for (String group : List.of("riders", "restaurants", "customers")) {
            String role = group.substring(0, group.length() - 1).toUpperCase(Locale.ROOT);
            for (var actor : batch.get(group)) {
                assertThat(actor.size()).isEqualTo(group.equals("riders") ? 3 : 2);
                if (group.equals("riders")) assertThat(actor.path("capacity").asInt()).isEqualTo(2);
                assertThat(ids.add(actor.get("id").asText())).isTrue();
                var identity = get("/api/auth/me", actor.get("token").asText(), 200);
                assertThat(identity.get("id")).isEqualTo(actor.get("id"));
                assertThat(identity.get("role").asText()).isEqualTo(role);
            }
        }
        assertThat(sql.queryForObject("select count(*) from users where email like '%@eval.invalid'", Integer.class))
                .isEqualTo(125);
        assertThat(sql.queryForObject("""
                select count(*) from riders where capacity=2 and active_assignments=0
                and abs(seed_lat-23.3441)<=0.005 and abs(seed_lng-85.3096)<=0.005
                """, Integer.class)).isEqualTo(100);
        assertThat(sql.queryForObject("""
                select count(*) from restaurants where abs(lat-23.3441)<=0.005 and abs(lng-85.3096)<=0.005
                """, Integer.class)).isEqualTo(5);
        var small = post(PATH, BATCH.replace("100", "1").replace(":2}", ":4}"), 200);
        assertThat(small.get("riders").size()).isOne();
        assertThat(small.get("riders").get(0).get("capacity").asInt()).isEqualTo(4);
    }

    @Test
    void rejectsInvalidBatches() {
        for (String value : List.of("-1", "501", "1.5", "null")) post(PATH, BATCH.replace("100", value), 400);
        post(PATH, BATCH.replace("23.3441", "91"), 400);
        post(PATH, BATCH.replace("85.3096", "-181"), 400);
        post(PATH, BATCH.replace(":2}", ":0}"), 400);
        post(PATH, BATCH.replace("rider_capacity", "riderCapacity"), 400);
    }
}
