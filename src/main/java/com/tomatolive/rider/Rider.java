package com.tomatolive.rider;

import com.tomatolive.user.User;
import jakarta.persistence.*;
import java.util.UUID;

@Entity
@Table(name = "riders")
public class Rider {
    @Id
    private UUID id;
    @MapsId @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "id")
    private User user;
    private int capacity;
    private int activeAssignments;
    private Double seedLat;
    private Double seedLng;

    protected Rider() {}

    public UUID id() { return id; }
    public int capacity() { return capacity; }
    public int activeAssignments() { return activeAssignments; }

    public Rider(User user, int capacity, Double lat, Double lng) {
        this.user = user;
        this.capacity = capacity;
        this.seedLat = lat;
        this.seedLng = lng;
    }
}
