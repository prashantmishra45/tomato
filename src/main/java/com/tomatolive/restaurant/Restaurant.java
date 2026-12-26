package com.tomatolive.restaurant;

import com.tomatolive.user.User;
import jakarta.persistence.*;
import java.util.UUID;

@Entity
@Table(name = "restaurants")
public class Restaurant {
    @Id
    private UUID id;
    @MapsId @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "id")
    private User user;
    private double lat;
    private double lng;

    protected Restaurant() {}

    public Restaurant(User user, double lat, double lng) {
        this.user = user;
        this.lat = lat;
        this.lng = lng;
    }
}
