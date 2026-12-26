package com.tomatolive.payment;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.*;
import com.tomatolive.common.Digests;
import jakarta.validation.Validator;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.io.IOException;
import java.util.Map;

@RestController
public class PaymentController {
    private final WebhookVerifier verifier;
    private final PaymentService service;
    private final Validator validator;
    private final ObjectReader reader;

    public PaymentController(WebhookVerifier verifier, PaymentService service, Validator validator, ObjectMapper mapper) {
        this.verifier = verifier;
        this.service = service;
        this.validator = validator;
        this.reader = mapper.readerFor(PaymentEvent.class)
                .with(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
                .with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    }

    @PostMapping("/api/payments/webhook")
    public Map<String, String> webhook(@RequestHeader HttpHeaders headers, @RequestBody byte[] body) {
        verifier.verify(headers.get("X-Signature"), body);
        PaymentEvent event;
        try {
            event = reader.readValue(body);
        } catch (IOException ex) {
            throw invalid();
        }
        if (event == null || !validator.validate(event).isEmpty()) throw invalid();
        service.apply(event, Digests.sha256(body));
        return Map.of("status", "SUCCEEDED");
    }

    private ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid payment event");
    }
}
