package com.tomatolive.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import com.tomatolive.common.ApiError;
import com.tomatolive.common.RateLimitFilter;
import com.tomatolive.common.RateLimitSettings;
import com.tomatolive.user.Role;
import io.micrometer.core.instrument.MeterRegistry;
import io.swagger.v3.oas.annotations.enums.SecuritySchemeType;
import io.swagger.v3.oas.annotations.security.SecurityScheme;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.*;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.*;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.core.*;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.security.oauth2.server.resource.authentication.*;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.*;
import org.springframework.security.web.access.AccessDeniedHandler;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.time.Duration;
import java.util.Base64;
import java.util.UUID;

@Configuration
@EnableConfigurationProperties({JwtSettings.class, RateLimitSettings.class})
@SecurityScheme(name = "bearer", type = SecuritySchemeType.HTTP, scheme = "bearer", bearerFormat = "JWT")
public class SecurityConfig {
    @Bean PasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(12); }

    @Bean
    SecretKey jwtKey(JwtSettings settings) {
        byte[] key = Base64.getDecoder().decode(settings.secret());
        if (key.length < 32) throw new IllegalArgumentException("JWT_SECRET needs at least 32 decoded bytes");
        return new SecretKeySpec(key, "HmacSHA256");
    }

    @Bean
    JwtEncoder encoder(SecretKey key) {
        return new NimbusJwtEncoder(new ImmutableSecret<>(key));
    }

    @Bean
    JwtDecoder decoder(SecretKey key) {
        var decoder = NimbusJwtDecoder.withSecretKey(key).build();
        OAuth2TokenValidator<Jwt> identity = jwt -> {
            try {
                UUID.fromString(jwt.getSubject());
                Role.valueOf(jwt.getClaimAsString("role"));
                if (jwt.getExpiresAt() != null) return OAuth2TokenValidatorResult.success();
            } catch (IllegalArgumentException | NullPointerException ignored) {
                // Missing or malformed identity.
            }
            return OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token"));
        };
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(new JwtTimestampValidator(Duration.ZERO),
                new JwtIssuerValidator(TokenService.ISSUER), identity));
        return decoder;
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http, ObjectMapper mapper, RateLimitSettings rateLimits,
                                 StringRedisTemplate redis, MeterRegistry metrics) throws Exception {
        var roles = new JwtGrantedAuthoritiesConverter();
        roles.setAuthorityPrefix("ROLE_");
        roles.setAuthoritiesClaimName("role");
        var converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(roles);
        var rateLimitFilter = new RateLimitFilter(rateLimits, redis, mapper, metrics);
        AuthenticationEntryPoint unauthorized = (req, res, ex) -> {
            if (rateLimitFilter.rejectAuthFailureIfLimited(req, res)) return;
            res.setHeader(HttpHeaders.WWW_AUTHENTICATE, "Bearer");
            writeError(mapper, res, HttpStatus.UNAUTHORIZED);
        };
        AccessDeniedHandler forbidden = (req, res, ex) -> writeError(mapper, res, HttpStatus.FORBIDDEN);
        return http.csrf(csrf -> csrf.disable())
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .requestMatchers(HttpMethod.GET, "/docs", "/swagger-ui/**", "/v3/api-docs/**",
                                "/actuator/health").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/auth/register", "/api/auth/login",
                                "/api/eval/actors", "/api/payments/webhook").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/riders/{id}/location").hasRole("RIDER")
                        .requestMatchers(HttpMethod.GET, "/api/riders/{id}/offers").hasRole("RIDER")
                        .requestMatchers(HttpMethod.POST, "/api/riders/{id}/offers/{offerId}/accept").hasRole("RIDER")
                        .requestMatchers(HttpMethod.POST, "/api/support/ask").hasRole("CUSTOMER")
                        .requestMatchers(HttpMethod.POST, "/api/orders").hasRole("CUSTOMER")
                        .requestMatchers(HttpMethod.GET, "/api/orders/{id}/track").hasRole("CUSTOMER")
                        .requestMatchers(HttpMethod.GET, "/api/orders/{id}")
                            .hasAnyRole("CUSTOMER", "RESTAURANT", "ADMIN", "RIDER")
                        .requestMatchers(HttpMethod.POST, "/api/orders/{id}/status")
                            .hasAnyRole("CUSTOMER", "RESTAURANT", "ADMIN", "RIDER")
                        .requestMatchers("/api/admin/**").hasRole("ADMIN")
                        .anyRequest().authenticated())
                .exceptionHandling(e -> e.authenticationEntryPoint(unauthorized).accessDeniedHandler(forbidden))
                .oauth2ResourceServer(o -> o.jwt(j -> j.jwtAuthenticationConverter(converter))
                        .authenticationEntryPoint(unauthorized).accessDeniedHandler(forbidden))
                .addFilterAfter(rateLimitFilter, BearerTokenAuthenticationFilter.class)
                .build();
    }

    private void writeError(ObjectMapper mapper, HttpServletResponse response, HttpStatus status) throws IOException {
        response.setStatus(status.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        mapper.writeValue(response.getOutputStream(), ApiError.of(status, status.getReasonPhrase()));
    }
}
