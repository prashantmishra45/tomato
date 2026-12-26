package com.tomatolive.dispatch;

import com.tomatolive.location.RiderCandidate;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class SurgePolicy {
    public record Decision(boolean active, double ratio, double multiplier) {}

    private SurgePolicy() {}

    public static Decision evaluate(int waitingDemand, int availableSupply, double threshold, double maxMultiplier) {
        double ratio = waitingDemand / Math.max(1.0, availableSupply);
        if (ratio < threshold) return new Decision(false, ratio, 1.0);
        double multiplier = Math.min(maxMultiplier, 1.0 + (ratio - threshold) * 0.5);
        return new Decision(true, ratio, multiplier);
    }

    public static List<RiderCandidate> rank(List<RiderCandidate> candidates, Map<UUID, Integer> pendingByRider,
                                            Decision decision, double capacityWeightKm) {
        if (!decision.active() || candidates.size() < 2 || capacityWeightKm <= 0) return candidates;
        double effectiveWeight = capacityWeightKm * decision.multiplier();
        return candidates.stream()
                .sorted(Comparator.comparingDouble((RiderCandidate c) -> {
                    int freeSlots = Math.max(1, c.capacity() - c.activeAssignments()
                            - pendingByRider.getOrDefault(c.riderId(), 0));
                    return c.distanceKm() - (freeSlots - 1) * effectiveWeight;
                }).thenComparingDouble(RiderCandidate::distanceKm)
                  .thenComparing(c -> c.riderId().toString()))
                .toList();
    }
}
