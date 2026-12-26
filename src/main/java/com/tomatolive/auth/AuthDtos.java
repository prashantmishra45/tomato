package com.tomatolive.auth;

import com.tomatolive.user.Role;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

public final class AuthDtos {
    private AuthDtos() {}

    public record Register(@NotBlank @Email @Size(max = 254) String email,
                           @NotBlank @Size(min = 10, max = 72) String password,
                           @NotNull Role role, @Min(1) @Max(20) Integer capacity,
                           @Min(-90) @Max(90) Double lat, @Min(-180) @Max(180) Double lng) {
        @AssertTrue
        public boolean isValidProfile() {
            return (role != Role.RIDER || capacity != null)
                    && (role != Role.RESTAURANT || (lat != null && lng != null))
                    && fitsBcrypt(password);
        }
    }

    public record Login(@Email @NotBlank @Size(max = 254) String email,
                        @NotBlank @Size(max = 72) String password) {
        @AssertTrue public boolean isValidLength() { return fitsBcrypt(password); }
    }

    private static boolean fitsBcrypt(String value) {
        return value == null || value.getBytes(StandardCharsets.UTF_8).length <= 72;
    }

    public record Session(UUID id, Role role, String token) {}
    public record Identity(UUID id, Role role) {}
}
