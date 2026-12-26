package com.tomatolive.tracking;

import com.tomatolive.order.OrderStatus;
import org.springframework.stereotype.Service;

@Service
public class EtaService {
    public record Point(double lat, double lng) {
        boolean valid() {
            return Double.isFinite(lat) && Double.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
        }
    }

    private final TrackingSettings settings;

    public EtaService(TrackingSettings settings) { this.settings = settings; }

    public Long estimate(OrderStatus status, Point rider, Point pickup, Point destination) {
        return secondsForDistance(status, remainingDistanceKm(status, rider, pickup, destination));
    }

    Long secondsForDistance(OrderStatus status, Double distance) {
        if (distance == null) return null;
        return (long) Math.ceil(distance * 3600 / settings.averageSpeedKmh())
                + (status == OrderStatus.PICKED_UP ? 0 : settings.pickupBufferSeconds());
    }

    public Double remainingDistanceKm(OrderStatus status, Point rider, Point pickup, Point destination) {
        if (rider == null || destination == null || !rider.valid() || !destination.valid()) return null;
        if (status != OrderStatus.READY && status != OrderStatus.PICKED_UP) return null;
        if (status == OrderStatus.READY && (pickup == null || !pickup.valid())) return null;
        boolean pickedUp = status == OrderStatus.PICKED_UP;
        double distance = pickedUp ? distance(rider, destination) : distance(rider, pickup) + distance(pickup, destination);
        return distance * settings.roadMultiplier();
    }

    private static double distance(Point a, Point b) {
        double lat = Math.toRadians(b.lat() - a.lat());
        double lng = Math.toRadians(b.lng() - a.lng());
        double h = Math.pow(Math.sin(lat / 2), 2) + Math.cos(Math.toRadians(a.lat()))
                * Math.cos(Math.toRadians(b.lat())) * Math.pow(Math.sin(lng / 2), 2);
        return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
    }
}
