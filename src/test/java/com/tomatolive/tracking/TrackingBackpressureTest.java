package com.tomatolive.tracking;

import com.tomatolive.order.*;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import java.time.*;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class TrackingBackpressureTest {
    @Test void eightBlockedWritersCannotPreventHealthyTerminalDelivery() throws Exception {
        var tracking = mock(TrackingService.class);
        var blocked = new CountDownLatch(8);
        var release = new CountDownLatch(1);
        var healthy = new CountDownLatch(1);
        var settings = new TrackingSettings(true, 900, 10, 16, 16, 5, 20, 1.3, 120);
        var metrics = new SimpleMeterRegistry();
        var emissions = new AtomicInteger();
        var streams = new TrackingStreams(tracking, settings, Clock.systemUTC(), metrics) {
            @Override SseEmitter newEmitter(long lifetime) {
                boolean slow = emissions.getAndIncrement() < 8;
                return new SseEmitter(lifetime) {
                    private int frames;
                    @Override public void send(SseEventBuilder frame) throws java.io.IOException {
                        if (++frames == 1) return;
                        if (slow) {
                            blocked.countDown();
                            try { release.await(10, TimeUnit.SECONDS); }
                            catch (InterruptedException ex) { Thread.currentThread().interrupt(); }
                        } else healthy.countDown();
                    }
                };
            }
        };
        try {
            UUID customer = UUID.randomUUID();
            for (int i = 0; i < 9; i++) {
                UUID order = UUID.randomUUID();
                when(tracking.current(eq(customer), eq(order)))
                        .thenReturn(snapshot(order, OrderStatus.PLACED), snapshot(order, OrderStatus.CANCELLED));
                streams.open(customer, order, Instant.now().plusSeconds(30));
                streams.invalidate(TrackingChange.order(order));
                if (i < 8) {
                    int count = 7 - i;
                    org.awaitility.Awaitility.await().atMost(Duration.ofSeconds(2))
                            .until(() -> blocked.getCount() == count);
                }
            }
            assertThat(healthy.await(2, TimeUnit.SECONDS)).isTrue();
            assertThat(blocked.getCount()).isZero();
            assertThat(metrics.get("tomato.tracking.delivery.queue").gauge().value()).isZero();
        } finally {
            release.countDown();
            streams.close();
        }
    }

    private TrackingSnapshot snapshot(UUID order, OrderStatus status) {
        var now = Instant.now();
        return new TrackingSnapshot(order, status, PaymentStatus.PENDING, null, null, null, null,
                null, null, null, now, null, now);
    }
}
