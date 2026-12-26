package com.tomatolive.tracking;

import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import java.util.UUID;

@RestController
@SecurityRequirement(name = "bearer")
class TrackingController {
    private final TrackingStreams streams;

    TrackingController(TrackingStreams streams) { this.streams = streams; }

    @GetMapping(path = "/api/orders/{id}/track", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    ResponseEntity<SseEmitter> track(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt) {
        var stream = streams.open(UUID.fromString(jwt.getSubject()), id, jwt.getExpiresAt());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header("X-Accel-Buffering", "no").body(stream);
    }
}
