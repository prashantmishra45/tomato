package com.tomatolive.location;

import java.time.Instant;
import java.util.UUID;

public record RiderCandidate(UUID riderId, double latitude, double longitude, double distanceKm,
                             Instant lastSeen, int capacity, int activeAssignments) {}
