package com.tomatolive.location;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import jakarta.validation.constraints.*;
import java.io.IOException;
import java.math.BigDecimal;

public record LocationPing(
        @NotNull @DecimalMin("-85.05112878") @DecimalMax("85.05112878")
        @JsonDeserialize(using = Coordinate.class) BigDecimal lat,
        @NotNull @DecimalMin("-180") @DecimalMax("180")
        @JsonDeserialize(using = Coordinate.class) BigDecimal lng) {

    // Default Jackson coercion would also accept quoted numbers.
    public static class Coordinate extends JsonDeserializer<BigDecimal> {
        @Override
        public BigDecimal deserialize(JsonParser parser, DeserializationContext context) throws IOException {
            if (!parser.currentToken().isNumeric() || parser.isNaN()) {
                throw JsonMappingException.from(parser, "Expected a finite JSON number");
            }
            return parser.getDecimalValue();
        }
    }
}
