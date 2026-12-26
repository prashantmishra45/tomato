package com.tomatolive.dispatch;

import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;

@RestController
@RequestMapping("/api/riders/{id}/offers")
@SecurityRequirement(name = "bearer")
public class OfferController {
    public record Offers(List<AssignmentService.PendingOffer> offers) {}
    private final AssignmentService assignments;

    OfferController(AssignmentService assignments) { this.assignments = assignments; }

    @GetMapping
    public Offers offers(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt) {
        authorize(id, jwt);
        return new Offers(assignments.offers(id));
    }

    @PostMapping("/{offerId}/accept")
    public AssignmentService.Assignment accept(@PathVariable UUID id, @PathVariable UUID offerId,
                                               @AuthenticationPrincipal Jwt jwt) {
        authorize(id, jwt);
        return assignments.accept(id, offerId);
    }

    private void authorize(UUID id, Jwt jwt) {
        if (!id.equals(UUID.fromString(jwt.getSubject()))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Rider access denied");
        }
    }
}
