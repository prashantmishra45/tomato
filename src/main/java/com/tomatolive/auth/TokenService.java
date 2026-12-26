package com.tomatolive.auth;

import com.tomatolive.user.User;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Service;
import java.time.Instant;

@Service
public class TokenService {
    static final String ISSUER = "tomato-live";
    private final JwtEncoder encoder;
    private final JwtSettings settings;

    public TokenService(JwtEncoder encoder, JwtSettings settings) {
        this.encoder = encoder;
        this.settings = settings;
    }

    public String issue(User user) {
        Instant now = Instant.now();
        var claims = JwtClaimsSet.builder().issuer(ISSUER).subject(user.id().toString())
                .claim("role", user.role().name()).issuedAt(now).expiresAt(now.plus(settings.ttl())).build();
        var header = JwsHeader.with(MacAlgorithm.HS256).build();
        return encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }
}
