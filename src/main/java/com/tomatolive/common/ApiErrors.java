package com.tomatolive.common;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestControllerAdvice
public class ApiErrors {
    @ExceptionHandler(Exception.class)
    ResponseEntity<ApiError> handle(Exception exception) {
        HttpStatus status = switch (exception) {
            case org.springframework.http.converter.HttpMessageNotReadableException ignored -> HttpStatus.BAD_REQUEST;
            case DataIntegrityViolationException ignored -> HttpStatus.CONFLICT;
            case ErrorResponse error -> HttpStatus.valueOf(error.getStatusCode().value());
            default -> HttpStatus.INTERNAL_SERVER_ERROR;
        };
        String message = exception instanceof ResponseStatusException reason && reason.getReason() != null
                ? reason.getReason() : status.getReasonPhrase();
        return ResponseEntity.status(status).body(ApiError.of(status, message));
    }
}
