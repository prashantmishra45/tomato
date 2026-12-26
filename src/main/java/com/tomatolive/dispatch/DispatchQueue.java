package com.tomatolive.dispatch;

import org.springframework.core.io.ClassPathResource;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;
import java.util.*;

@Component
class DispatchQueue {
    static final String STREAM = "tomato:dispatch:jobs";
    private static final List<String> KEYS = List.of(STREAM);
    private static final DefaultRedisScript<String> PUBLISH = script("publish", String.class);
    private static final DefaultRedisScript<List> READ = script("read", List.class);
    private static final DefaultRedisScript<Long> ACK = script("ack", Long.class);
    private final StringRedisTemplate redis;

    DispatchQueue(StringRedisTemplate redis) { this.redis = redis; }

    void publish(UUID event, UUID order) {
        Objects.requireNonNull(redis.execute(PUBLISH, KEYS, event.toString(), order.toString()));
    }

    List<?> read(String consumer, String cursor, DispatchSettings settings) {
        return Objects.requireNonNull(redis.execute(READ, KEYS, consumer,
                Long.toString(settings.reclaimSeconds() * 1000L), cursor, Integer.toString(settings.batch())));
    }

    void ack(String id) { redis.execute(ACK, KEYS, id); }

    private static <T> DefaultRedisScript<T> script(String name, Class<T> type) {
        var script = new DefaultRedisScript<T>();
        script.setLocation(new ClassPathResource("redis/dispatch-" + name + ".lua"));
        script.setResultType(type);
        return script;
    }
}
