package com.tomatolive.evaluation;

import com.tomatolive.auth.TokenService;
import com.tomatolive.evaluation.ActorBatch.*;
import com.tomatolive.user.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.ArrayList;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

@Service
public class ActorService {
    private final AccountService accounts;
    private final TokenService tokens;

    public ActorService(AccountService accounts, TokenService tokens) {
        this.accounts = accounts;
        this.tokens = tokens;
    }

    @Transactional
    public ActorBatch provision(Request request) {
        var riders = new ArrayList<RiderToken>();
        var restaurants = new ArrayList<Token>();
        var customers = new ArrayList<Token>();
        for (int i = 0; i < request.riders(); i++) {
            var rider = create(Role.RIDER, request);
            riders.add(new RiderToken(rider.id(), rider.token(), request.riderCapacity()));
        }
        for (int i = 0; i < request.restaurants(); i++) restaurants.add(create(Role.RESTAURANT, request));
        for (int i = 0; i < request.customers(); i++) customers.add(create(Role.CUSTOMER, request));
        return new ActorBatch(riders, restaurants, customers);
    }

    private Token create(Role role, Request request) {
        var account = new User(UUID.randomUUID() + "@eval.invalid", null, role);
        var user = accounts.create(account, request.riderCapacity(),
                nearby(request.near().lat(), 90), nearby(request.near().lng(), 180));
        return new Token(user.id(), tokens.issue(user));
    }

    private double nearby(double center, int limit) {
        return ThreadLocalRandom.current().nextDouble(Math.max(-limit, center - 0.005),
                Math.min(limit, center + 0.005));
    }
}
