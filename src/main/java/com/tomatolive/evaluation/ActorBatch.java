package com.tomatolive.evaluation;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;

public record ActorBatch(List<RiderToken> riders, List<Token> restaurants, List<Token> customers) {
    public record Token(UUID id, String token) {}
    public record RiderToken(UUID id, String token, int capacity) {}

    public record Point(@NotNull @Min(-90) @Max(90) Double lat,
                        @NotNull @Min(-180) @Max(180) Double lng) {}

    public record Request(@NotNull @Min(0) @Max(500) Integer riders,
                          @NotNull @Min(0) @Max(500) Integer restaurants,
                          @NotNull @Min(0) @Max(500) Integer customers,
                          @NotNull @Valid Point near,
                          @JsonProperty("rider_capacity") @NotNull @Min(1) @Max(20) Integer riderCapacity) {
        @AssertTrue
        public boolean isNonEmpty() {
            return riders != null && restaurants != null && customers != null
                    && (riders > 0 || restaurants > 0 || customers > 0);
        }
    }
}
