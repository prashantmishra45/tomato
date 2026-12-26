package com.tomatolive.auth;

import com.tomatolive.user.Role;
import com.tomatolive.user.User;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class SecurityTest {
    private final SecurityConfig config = new SecurityConfig();
    private final JwtSettings settings = new JwtSettings(
            Base64.getEncoder().encodeToString(new byte[32]), Duration.ofHours(1));

    @Test
    void rejectsExpiredEvenWithCorrectSignature() {
        var key = config.jwtKey(settings);
        var claims = JwtClaimsSet.builder().issuer(TokenService.ISSUER).subject(UUID.randomUUID().toString())
                .claim("role", "RIDER").issuedAt(Instant.now().minusSeconds(60))
                .expiresAt(Instant.now().minusSeconds(1)).build();
        var token = config.encoder(key).encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims));
        assertThatThrownBy(() -> config.decoder(key).decode(token.getTokenValue()))
                .isInstanceOf(JwtValidationException.class).hasMessageContaining("expired");
    }

    @Test
    void signedClaimsMatchAccountAndConfiguredLifetime() {
        var key = config.jwtKey(settings);
        var account = mock(User.class);
        when(account.id()).thenReturn(UUID.randomUUID());
        when(account.role()).thenReturn(Role.CUSTOMER);
        String token = new TokenService(config.encoder(key), settings).issue(account);
        var jwt = config.decoder(key).decode(token);
        assertThat(jwt.getSubject()).isEqualTo(account.id().toString());
        assertThat(jwt.getClaimAsString("role")).isEqualTo("CUSTOMER");
        assertThat(Duration.between(jwt.getIssuedAt(), jwt.getExpiresAt())).isEqualTo(settings.ttl());
    }

    @Test
    void rejectsShortKeysAndInvalidLifetimes() {
        assertThatIllegalArgumentException().isThrownBy(() -> config.jwtKey(new JwtSettings("AAAA", settings.ttl())));
        assertThatIllegalArgumentException().isThrownBy(() -> new JwtSettings(settings.secret(), Duration.ZERO));
    }

    @Test
    void bcryptUsesFreshSalt() {
        var encoder = config.passwordEncoder();
        var hash = encoder.encode("test-only-password");
        assertThat(hash).isNotEqualTo(encoder.encode("test-only-password"));
        assertThat(encoder.matches("test-only-password", hash)).isTrue();
    }
}
