package com.tomatolive.location;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import java.util.concurrent.TimeUnit;

@Component
public class LocationCleanup {
    private static final Logger LOG = LoggerFactory.getLogger(LocationCleanup.class);
    private final RedisLocationRepository locations;

    LocationCleanup(RedisLocationRepository locations) {
        this.locations = locations;
    }

    public long removeStale() {
        return locations.removeStale();
    }

    @Scheduled(fixedDelayString = "${tomato.location.cleanup-interval-seconds}",
               initialDelayString = "${tomato.location.cleanup-interval-seconds}", timeUnit = TimeUnit.SECONDS)
    void run() {
        try {
            removeStale();
        } catch (ResponseStatusException ex) {
            LOG.warn("Rider cleanup unavailable, retrying at the next interval");
        }
    }
}
