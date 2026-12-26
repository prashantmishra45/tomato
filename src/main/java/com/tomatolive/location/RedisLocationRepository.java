package com.tomatolive.location;

import org.springframework.core.io.ClassPathResource;
import org.springframework.data.geo.Distance;
import org.springframework.data.geo.Metrics;
import org.springframework.data.redis.domain.geo.GeoReference;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Repository;
import org.springframework.web.server.ResponseStatusException;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;

@Repository
class RedisLocationRepository {
    static final String GEO = "tomato:location:{riders}:geo";
    static final String HEARTBEAT = "tomato:location:{riders}:heartbeat";
    static final int BATCH = 256;
    private static final List<String> KEYS = List.of(GEO, HEARTBEAT);
    private static final RedisScript<Long> CLEANUP = script("cleanup", Long.class);
    private static final RedisScript<Long> PING = script("ping", Long.class);
    private static final RedisScript<List> SNAPSHOTS = script("snapshots", List.class);
    private final StringRedisTemplate redis;
    private final LocationSettings settings;

    RedisLocationRepository(StringRedisTemplate redis, LocationSettings settings) {
        this.redis = redis;
        this.settings = settings;
    }

    private static <T> RedisScript<T> script(String name, Class<T> type) {
        var script = new DefaultRedisScript<T>();
        script.setLocation(new ClassPathResource("redis/" + name + ".lua"));
        script.setResultType(type);
        return script;
    }

    List<UUID> nearby(double lat, double lng, double radiusKm) {
        var matches = required(() -> redis.opsForGeo().search(GEO, GeoReference.fromCoordinate(lng, lat),
                new Distance(radiusKm, Metrics.KILOMETERS)));
        var ids = new ArrayList<UUID>();
        for (var match : matches) {
            try {
                ids.add(UUID.fromString(match.getContent().getName()));
            } catch (IllegalArgumentException ignored) {
                // Ignore malformed members. Only authenticated UUIDs can have a rider profile.
            }
        }
        return ids;
    }

    long removeStale() {
        return required(() -> redis.execute(CLEANUP, KEYS, Long.toString(settings.timeoutMillis()),
                Integer.toString(BATCH)));
    }

    Instant ping(UUID id, double lat, double lng) {
        long millis = required(() -> redis.execute(PING, KEYS, id.toString(),
                Double.toString(lng), Double.toString(lat)));
        return Instant.ofEpochMilli(millis);
    }

    List<LocationSnapshot> snapshots(List<UUID> ids) {
        if (ids.isEmpty()) return List.of();
        if (ids.size() > BATCH) throw new IllegalArgumentException("Snapshot batch too large");
        Object[] args = ids.stream().map(UUID::toString).toArray();
        List<?> rows = required(() -> redis.execute(SNAPSHOTS, KEYS, args));
        long now = Long.parseLong(rows.getFirst().toString());
        var result = new ArrayList<LocationSnapshot>();
        for (int i = 1; i < rows.size(); i += 4) {
            UUID id = UUID.fromString(rows.get(i).toString());
            double lng = Double.parseDouble(rows.get(i + 1).toString());
            double lat = Double.parseDouble(rows.get(i + 2).toString());
            long seen = Long.parseLong(rows.get(i + 3).toString());
            result.add(new LocationSnapshot(id, lat, lng, settings.fresh(now, seen), Instant.ofEpochMilli(seen)));
        }
        return List.copyOf(result);
    }

    private <T> T required(Supplier<T> operation) {
        try {
            T result = operation.get();
            if (result != null) return result;
        } catch (DataAccessException ex) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Location store unavailable", ex);
        }
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Location store unavailable");
    }
}
