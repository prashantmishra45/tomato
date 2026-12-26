package com.tomatolive;

import com.fasterxml.jackson.databind.JsonNode;
import com.tomatolive.location.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.*;
import org.springframework.test.context.TestPropertySource;
import org.springframework.web.server.ResponseStatusException;
import java.util.UUID;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

// Dedicated context and disposable Redis for a real connection failure.
@TestPropertySource(properties = "tomato.eval-enabled=true")
class LocationOutageTest extends ApiTestBase {
    @Autowired LocationService locations;
    @Autowired RiderDiscovery discovery;

    @Test
    void lossOfRedisNeverFallsBackToSeeds() {
        var actor = post("/api/eval/actors", """
                {"riders":1,"customers":0,"restaurants":0,"near":{"lat":23,"lng":85},"rider_capacity":2}
                """, 200).at("/riders/0");
        UUID id = UUID.fromString(actor.get("id").asText());
        var headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(actor.get("token").asText());
        var request = new HttpEntity<>("{\"lat\":23,\"lng\":85}", headers);
        String path = "/api/riders/" + id + "/location";
        check(http.postForEntity(path, request, JsonNode.class), 200);
        redis.stop();
        check(http.postForEntity(path, request, JsonNode.class), 503);
        assertThatThrownBy(() -> locations.getCurrentLocation(id))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("503");
        assertThatThrownBy(() -> discovery.findEligibleRiders(23, 85, 1))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("503");
    }
}
