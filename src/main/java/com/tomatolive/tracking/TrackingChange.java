package com.tomatolive.tracking;

import java.util.UUID;

public record TrackingChange(UUID id, boolean rider) {
    public static TrackingChange order(UUID id) { return new TrackingChange(id, false); }
    public static TrackingChange rider(UUID id) { return new TrackingChange(id, true); }
}
