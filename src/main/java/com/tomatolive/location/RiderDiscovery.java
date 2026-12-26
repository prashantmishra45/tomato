package com.tomatolive.location;

import com.tomatolive.rider.Rider;
import com.tomatolive.rider.RiderRepository;
import org.springframework.stereotype.Service;
import java.util.*;

@Service
public class RiderDiscovery {
    private final RiderRepository riders;
    private final RedisLocationRepository locations;
    private final LocationSettings settings;

    RiderDiscovery(RiderRepository riders, RedisLocationRepository locations, LocationSettings settings) {
        this.riders = riders;
        this.locations = locations;
        this.settings = settings;
    }

    public List<RiderCandidate> findEligibleRiders(double lat, double lng, int maxResults) {
        return findEligibleRiders(lat, lng, settings.searchRadiusKm(), maxResults);
    }

    public List<RiderCandidate> findEligibleRiders(double lat, double lng, double radiusKm, int maxResults) {
        if (maxResults < 1 || maxResults > 500) throw new IllegalArgumentException("Invalid result limit");
        return ranked(lat, lng, radiusKm).stream().limit(maxResults).toList();
    }

    public List<RiderCandidate> ranked(double lat, double lng) {
        return ranked(lat, lng, settings.searchRadiusKm());
    }

    public boolean withinSearchRadius(double lat, double lng, LocationSnapshot point) {
        return distanceKm(lat, lng, point.lat(), point.lng()) <= settings.searchRadiusKm();
    }

    private List<RiderCandidate> ranked(double lat, double lng, double radiusKm) {
        if (!Double.isFinite(lat) || !Double.isFinite(lng) || Math.abs(lat) > 85.05112878 || Math.abs(lng) > 180) {
            throw new IllegalArgumentException("Pickup outside Redis GEO coverage");
        }
        if (!Double.isFinite(radiusKm) || radiusKm < 0.001 || radiusKm > 100) {
            throw new IllegalArgumentException("Invalid search radius or result limit");
        }
        List<UUID> ids = locations.nearby(lat, lng, radiusKm);
        var eligible = new ArrayList<RiderCandidate>();
        for (int start = 0; start < ids.size(); start += RedisLocationRepository.BATCH) {
            int end = Math.min(ids.size(), start + RedisLocationRepository.BATCH);
            var profiles = new HashMap<UUID, Rider>();
            for (Rider rider : riders.availableAmong(ids.subList(start, end))) {
                profiles.put(rider.id(), rider);
            }
            for (LocationSnapshot point : locations.snapshots(List.copyOf(profiles.keySet()))) {
                if (!point.online()) continue;
                // A rider may have moved after GEOSEARCH. Rank the position paired with this heartbeat.
                double km = distanceKm(lat, lng, point.lat(), point.lng());
                if (km > radiusKm) continue;
                Rider rider = profiles.get(point.riderId());
                eligible.add(new RiderCandidate(point.riderId(), point.lat(), point.lng(), km, point.lastSeen(),
                        rider.capacity(), rider.activeAssignments()));
            }
        }
        return eligible.stream().sorted(Comparator.comparingDouble(RiderCandidate::distanceKm)
                .thenComparing(c -> c.riderId().toString())).toList();
    }

    private static double distanceKm(double lat, double lng, double otherLat, double otherLng) {
        double dy = Math.sin(Math.toRadians(otherLat - lat) / 2);
        double dx = Math.sin(Math.toRadians(otherLng - lng) / 2);
        double a = dy * dy + Math.cos(Math.toRadians(lat)) * Math.cos(Math.toRadians(otherLat)) * dx * dx;
        // Use the same spherical radius as Redis GEO.
        return 2 * 6372.797560856 * Math.asin(Math.sqrt(Math.min(1, a)));
    }
}
