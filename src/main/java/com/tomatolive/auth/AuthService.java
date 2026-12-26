package com.tomatolive.auth;

import com.tomatolive.auth.AuthDtos.*;
import com.tomatolive.user.*;
import jakarta.validation.Validator;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import java.util.UUID;

@Service
public class AuthService {
    private final AccountService accounts;
    private final UserRepository users;
    private final PasswordEncoder passwords;
    private final TokenService tokens;
    private final String dummyHash;

    public AuthService(AccountService accounts, UserRepository users, PasswordEncoder passwords, TokenService tokens) {
        this.accounts = accounts;
        this.users = users;
        this.passwords = passwords;
        this.tokens = tokens;
        dummyHash = passwords.encode(UUID.randomUUID().toString());
    }

    Session register(Register request) {
        if (request.role() == Role.ADMIN) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Admin registration is restricted");
        }
        var user = new User(request.email(), passwords.encode(request.password()), request.role());
        return session(accounts.create(user, request.capacity(), request.lat(), request.lng()));
    }

    Session login(Login request) {
        var user = users.findByEmail(User.normalize(request.email()));
        var hash = user.map(User::passwordHash);
        if (!passwords.matches(request.password(), hash.orElse(dummyHash)) || hash.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid credentials");
        }
        return session(user.orElseThrow());
    }

    private Session session(User user) {
        return new Session(user.id(), user.role(), tokens.issue(user));
    }

    @Bean
    ApplicationRunner provisionAdmin(@Value("${tomato.admin-email}") String email,
                                     @Value("${tomato.admin-password}") String password,
                                     Validator validator) {
        return args -> {
            if (email.isBlank() && password.isBlank()) return;
            var admin = new Register(email, password, Role.ADMIN, null, null, null);
            if (!validator.validate(admin).isEmpty()) {
                throw new IllegalStateException("Invalid admin bootstrap configuration");
            }
            users.findByEmail(User.normalize(email)).ifPresentOrElse(existing -> {
                if (existing.role() != Role.ADMIN) {
                    throw new IllegalStateException("Admin bootstrap email is already in use");
                }
            }, () -> accounts.create(new User(email, passwords.encode(password), Role.ADMIN), null, null, null));
        };
    }
}
