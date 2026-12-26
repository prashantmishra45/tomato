package com.tomatolive.evaluation;

import jakarta.validation.Valid;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;

@RestController
@ConditionalOnProperty(name = "tomato.eval-enabled", havingValue = "true")
public class EvaluationController {
    private final ActorService service;

    public EvaluationController(ActorService service) { this.service = service; }

    @PostMapping("/api/eval/actors")
    public ActorBatch provision(@Valid @RequestBody ActorBatch.Request request) {
        return service.provision(request);
    }
}
