package com.tomatolive.common;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.filter.OncePerRequestFilter;
import java.io.IOException;
import java.util.List;

public class RateLimitFilter extends OncePerRequestFilter {
    private static final Logger LOG = LoggerFactory.getLogger(RateLimitFilter.class);
    private static final DefaultRedisScript<List> SCRIPT = loadScript();

    private static final String AUTH_COUNTED = RateLimitFilter.class.getName() + ".authCounted";
    private final RateLimitSettings settings;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    private final MeterRegistry metrics;

    public RateLimitFilter(RateLimitSettings settings, StringRedisTemplate redis,
                           ObjectMapper mapper, MeterRegistry metrics) {
        this.settings = settings;
        this.redis = redis;
        this.mapper = mapper;
        this.metrics = metrics;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if (!settings.enabled()) return true;
        String path = request.getRequestURI();
        return path.equals("/actuator/health")
                || path.equals("/docs")
                || path.startsWith("/swagger-ui/")
                || path.startsWith("/v3/api-docs")
                || path.equals("/api/payments/webhook")
                || path.equals("/api/eval/actors");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain chain) throws ServletException, IOException {
        String scope = resolveScope(request.getRequestURI());
        if (!checkAndWrite(request, response, scope, resolvePrincipal(request))) return;
        if (scope.equals("auth")) request.setAttribute(AUTH_COUNTED, true);
        chain.doFilter(request, response);
    }

    /**
     * Enforces the auth IP limit when JWT authentication fails before the filter runs.
     * Returns true if the request was already rejected with HTTP 429.
     */
    public boolean rejectAuthFailureIfLimited(HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        // Missing credentials on /api/auth/me already passed through the IP auth bucket.
        if (!settings.enabled() || Boolean.TRUE.equals(request.getAttribute(AUTH_COUNTED))) return false;
        String ip = request.getRemoteAddr();
        String principal = "ip:" + (ip == null ? "unknown" : ip);
        return !checkAndWrite(request, response, "auth", principal);
    }

    private boolean checkAndWrite(HttpServletRequest request, HttpServletResponse response,
                                  String scope, String principal) throws IOException {
        int limit = limitFor(scope);
        String key = "tomato:ratelimit:" + scope + ":" + principal;
        try {
            List<?> res = redis.execute(SCRIPT, List.of(key), Integer.toString(settings.windowSeconds()));
            if (res == null || res.size() < 2) return true;
            long count = Long.parseLong(res.get(0).toString());
            long ttl = Math.max(1L, Long.parseLong(res.get(1).toString()));
            response.setHeader("X-RateLimit-Limit", Integer.toString(limit));
            response.setHeader("X-RateLimit-Remaining", Long.toString(Math.max(0L, limit - count)));
            if (count > limit) {
                metrics.counter("tomato.ratelimit.rejected", "scope", scope).increment();
                response.setHeader("Retry-After", Long.toString(ttl));
                response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
                response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                mapper.writeValue(response.getOutputStream(),
                        ApiError.of(HttpStatus.TOO_MANY_REQUESTS, "Rate limit exceeded"));
                return false;
            }
        } catch (DataAccessException ex) {
            // Fail open on transient Redis issues so unrelated endpoints remain available.
            metrics.counter("tomato.ratelimit.error", "scope", scope).increment();
            LOG.warn("Rate limiter unavailable scope={} exception={}", scope, ex.getClass().getSimpleName());
        }
        return true;
    }

    private String resolveScope(String path) {
        if (path.startsWith("/api/auth/")) return "auth";
        if (path.equals("/api/support/ask")) return "support";
        if (path.startsWith("/api/riders/") && path.endsWith("/location")) return "ping";
        return "default";
    }

    private int limitFor(String scope) {
        return switch (scope) {
            case "auth" -> settings.authMax();
            case "support" -> settings.supportMax();
            case "ping" -> settings.pingMax();
            default -> settings.defaultMax();
        };
    }

    private String resolvePrincipal(HttpServletRequest request) {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof Jwt jwt && jwt.getSubject() != null) {
            return "user:" + jwt.getSubject();
        }
        String ip = request.getRemoteAddr();
        return "ip:" + (ip == null ? "unknown" : ip);
    }

    private static DefaultRedisScript<List> loadScript() {
        var script = new DefaultRedisScript<List>();
        script.setLocation(new ClassPathResource("redis/rate-limit.lua"));
        script.setResultType(List.class);
        return script;
    }
}
