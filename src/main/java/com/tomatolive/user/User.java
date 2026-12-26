package com.tomatolive.user;

import jakarta.persistence.*;
import java.util.Locale;
import java.util.UUID;

@Entity
@Table(name = "users")
public class User {
    @Id @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;
    private String email;
    private String passwordHash;
    @Enumerated(EnumType.STRING)
    private Role role;

    protected User() {}

    public User(String email, String passwordHash, Role role) {
        this.email = normalize(email);
        this.passwordHash = passwordHash;
        this.role = role;
    }

    public static String normalize(String email) {
        return email.toLowerCase(Locale.ROOT);
    }

    public UUID id() { return id; }
    public Role role() { return role; }
    public String passwordHash() { return passwordHash; }
}
