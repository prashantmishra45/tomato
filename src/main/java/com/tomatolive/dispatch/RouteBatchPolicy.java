package com.tomatolive.dispatch;

import java.util.List;

public final class RouteBatchPolicy {
    private static final double EARTH_RADIUS_KM = 6372.797560856;

    public record Route(double pickupLat, double pickupLng, double deliveryLat, double deliveryLng) {}

    private RouteBatchPolicy() {}

    public static boolean compatible(List<Route> existingActive, Route candidate, DispatchBonusSettings settings) {
        if (existingActive.isEmpty()) return true;
        // Strict two-order batching ceiling when batching is enabled.
        if (existingActive.size() >= 2) return false;
        return compatible(existingActive.getFirst(), candidate,
                settings.batchMaxPickupKm(), settings.batchMaxDropoffKm(), settings.batchMaxDetourKm());
    }

    public static boolean compatible(Route existing, Route candidate,
                                     double maxPickupKm, double maxDropoffKm, double maxDetourKm) {
        double pickupGap = distanceKm(existing.pickupLat(), existing.pickupLng(),
                candidate.pickupLat(), candidate.pickupLng());
        if (pickupGap > maxPickupKm) return false;
        double dropoffGap = distanceKm(existing.deliveryLat(), existing.deliveryLng(),
                candidate.deliveryLat(), candidate.deliveryLng());
        if (dropoffGap > maxDropoffKm) return false;
        double directExisting = distanceKm(existing.pickupLat(), existing.pickupLng(),
                existing.deliveryLat(), existing.deliveryLng());
        double seq1 = pickupGap
                + distanceKm(candidate.pickupLat(), candidate.pickupLng(), existing.deliveryLat(), existing.deliveryLng())
                + dropoffGap;
        double seq2 = pickupGap
                + distanceKm(candidate.pickupLat(), candidate.pickupLng(), candidate.deliveryLat(), candidate.deliveryLng())
                + dropoffGap;
        double detour = Math.min(seq1, seq2) - directExisting;
        return detour <= maxDetourKm;
    }

    static double distanceKm(double lat, double lng, double otherLat, double otherLng) {
        double dy = Math.sin(Math.toRadians(otherLat - lat) / 2);
        double dx = Math.sin(Math.toRadians(otherLng - lng) / 2);
        double a = dy * dy + Math.cos(Math.toRadians(lat)) * Math.cos(Math.toRadians(otherLat)) * dx * dx;
        return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, a)));
    }
}
