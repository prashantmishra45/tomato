package com.tomatolive.support;

import com.fasterxml.jackson.annotation.JsonProperty;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;

@RestController
@SecurityRequirement(name = "bearer")
class SupportController {
    private final SupportService support;

    SupportController(SupportService support) { this.support = support; }

    record Question(@JsonProperty("order_id") @NotNull UUID orderId,
                    @NotBlank @Size(max = 1000) @com.fasterxml.jackson.databind.annotation.JsonDeserialize(
                            using = QuestionText.class) String question) {}

    static class QuestionText extends com.fasterxml.jackson.databind.JsonDeserializer<String> {
        @Override
        public String deserialize(com.fasterxml.jackson.core.JsonParser parser,
                                  com.fasterxml.jackson.databind.DeserializationContext context) throws java.io.IOException {
            if (!parser.hasToken(com.fasterxml.jackson.core.JsonToken.VALUE_STRING)) {
                throw com.fasterxml.jackson.databind.JsonMappingException.from(parser, "Question must be a string");
            }
            return parser.getText();
        }
    }

    @PostMapping("/api/support/ask")
    SupportService.Answer ask(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Question request) {
        return support.ask(UUID.fromString(jwt.getSubject()), request.orderId(), request.question());
    }
}
