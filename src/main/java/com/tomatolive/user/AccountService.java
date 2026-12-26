package com.tomatolive.user;

import com.tomatolive.restaurant.*;
import com.tomatolive.rider.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AccountService {
    private final UserRepository users;
    private final RiderRepository riders;
    private final RestaurantRepository restaurants;

    public AccountService(UserRepository users, RiderRepository riders, RestaurantRepository restaurants) {
        this.users = users;
        this.riders = riders;
        this.restaurants = restaurants;
    }

    @Transactional
    public User create(User account, Integer capacity, Double lat, Double lng) {
        User user = users.save(account);
        switch (user.role()) {
            case RIDER -> riders.save(new Rider(user, capacity, lat, lng));
            case RESTAURANT -> restaurants.save(new Restaurant(user, lat, lng));
            case ADMIN, CUSTOMER -> { }
        }
        return user;
    }
}
