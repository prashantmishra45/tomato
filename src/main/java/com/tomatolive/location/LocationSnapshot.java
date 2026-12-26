package com.tomatolive.location;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.Instant;
import java.util.UUID;

public record LocationSnapshot(@JsonProperty("rider_id") UUID riderId,
                               double lat, double lng, boolean online,
                               @JsonProperty("last_seen") Instant lastSeen) {}
