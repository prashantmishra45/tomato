package com.tomatolive.dispatch;

import com.tomatolive.location.RiderCandidate;
import org.junit.jupiter.api.Test;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import static org.assertj.core.api.Assertions.assertThat;

class BonusPolicyTest {
    private final DispatchBonusSettings settings = new DispatchBonusSettings(
            true, 1.0, 2.0, 2.5, true, 1.5, 2.0, 0.75);

    @Test
    void routeBatchPolicyAcceptsCloseRouteAndRejectsFarOrFullBatch() {
        var base = new RouteBatchPolicy.Route(23.3441, 85.3096, 23.3550, 85.3200);
        var compatible = new RouteBatchPolicy.Route(23.3450, 85.3100, 23.3570, 85.3220);
        var farPickup = new RouteBatchPolicy.Route(23.3700, 85.3096, 23.3570, 85.3220);
        var farDropoff = new RouteBatchPolicy.Route(23.3450, 85.3100, 23.3900, 85.3600);

        assertThat(RouteBatchPolicy.compatible(List.of(), base, settings)).isTrue();
        assertThat(RouteBatchPolicy.compatible(List.of(base), compatible, settings)).isTrue();
        assertThat(RouteBatchPolicy.compatible(List.of(base), farPickup, settings)).isFalse();
        assertThat(RouteBatchPolicy.compatible(List.of(base), farDropoff, settings)).isFalse();
        assertThat(RouteBatchPolicy.compatible(List.of(base, compatible), compatible, settings)).isFalse();
    }

    @Test
    void surgePolicyKeepsDistanceOrderBelowThresholdAndFavorsFreeCapacityAboveThreshold() {
        var now = Instant.now();
        var singleSlotNear = new RiderCandidate(UUID.fromString("00000000-0000-0000-0000-000000000001"),
                23.34, 85.31, 0.5, now, 1, 0);
        var multiSlotFar = new RiderCandidate(UUID.fromString("00000000-0000-0000-0000-000000000002"),
                23.35, 85.31, 1.0, now, 3, 0);
        var candidates = List.of(singleSlotNear, multiSlotFar);

        var calm = SurgePolicy.evaluate(2, 2, 1.5, 2.0);
        assertThat(calm.active()).isFalse();
        assertThat(calm.multiplier()).isEqualTo(1.0);
        assertThat(SurgePolicy.rank(candidates, Map.of(), calm, 0.75))
                .extracting(RiderCandidate::riderId)
                .containsExactly(singleSlotNear.riderId(), multiSlotFar.riderId());

        var surging = SurgePolicy.evaluate(8, 2, 1.5, 2.0);
        assertThat(surging.active()).isTrue();
        assertThat(surging.multiplier()).isEqualTo(2.0);
        // multiSlotFar effective score = 1.0 - (3 - 1) * 0.75 * 2.0 = -2.0 < 0.5
        assertThat(SurgePolicy.rank(candidates, Map.of(), surging, 0.75))
                .extracting(RiderCandidate::riderId)
                .containsExactly(multiSlotFar.riderId(), singleSlotNear.riderId());

        // Multiplier scaling changes ranking: with smaller weight, mild surge keeps near single-slot rider first
        // while peak surge flips to the farther multi-slot rider.
        var mildSurge = SurgePolicy.evaluate(3, 2, 1.5, 2.0); // ratio=1.5 -> multiplier=1.0
        var peakSurge = SurgePolicy.evaluate(7, 2, 1.5, 2.0); // ratio=3.5 -> multiplier=2.0
        assertThat(mildSurge.active()).isTrue();
        assertThat(mildSurge.multiplier()).isEqualTo(1.0);
        assertThat(SurgePolicy.rank(candidates, Map.of(), mildSurge, 0.2))
                .extracting(RiderCandidate::riderId)
                .containsExactly(singleSlotNear.riderId(), multiSlotFar.riderId());
        assertThat(SurgePolicy.rank(candidates, Map.of(), peakSurge, 0.2))
                .extracting(RiderCandidate::riderId)
                .containsExactly(multiSlotFar.riderId(), singleSlotNear.riderId());
    }
}
