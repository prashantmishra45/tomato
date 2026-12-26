package com.tomatolive.location;

import com.tomatolive.rider.RiderRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;

@Service
public class LocationService {
    private final RiderRepository riders;
    private final RedisLocationRepository locations;

    LocationService(RiderRepository riders, RedisLocationRepository locations) {
        this.riders = riders;
        this.locations = locations;
    }

    LocationSnapshot update(UUID caller, UUID riderId, LocationPing ping) {
        if (!caller.equals(riderId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Rider access denied");
        }
        if (!riders.hasRiderProfile(riderId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Rider profile not found");
        }
        double lat = ping.lat().doubleValue();
        double lng = ping.lng().doubleValue();
        var seen = locations.ping(riderId, lat, lng);
        return new LocationSnapshot(riderId, lat, lng, true, seen);
    }

    public Optional<LocationSnapshot> getCurrentLocation(UUID riderId) {
        return locations.snapshots(List.of(riderId)).stream().findFirst();
    }
}
