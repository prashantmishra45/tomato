package com.tomatolive.common;

import org.hibernate.exception.ConstraintViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.http.*;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestControllerAdvice
public class ApiErrors {
    private static final Logger LOG = LoggerFactory.getLogger(ApiErrors.class);

    @ExceptionHandler(org.springframework.web.context.request.async.AsyncRequestNotUsableException.class)
    void disconnectedClient() {
        // The async response is already closed, so there is nothing left to write.
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<ApiError> handle(Exception exception) {
        HttpStatus status = switch (exception) {
            case org.springframework.http.converter.HttpMessageNotReadableException ignored -> HttpStatus.BAD_REQUEST;
            case MethodArgumentTypeMismatchException ignored -> HttpStatus.BAD_REQUEST;
            case ErrorResponse error -> HttpStatus.valueOf(error.getStatusCode().value());
            default -> HttpStatus.INTERNAL_SERVER_ERROR;
        };
        if (status.is5xxServerError()) {
            Throwable root = exception;
            while (root.getCause() != null) {
                if (root instanceof ConstraintViolationException violation
                        && "users_email_key".equals(violation.getConstraintName())) {
                    return ResponseEntity.status(409).body(ApiError.of(HttpStatus.CONFLICT, "Email already registered"));
                }
                root = root.getCause();
            }
            LOG.error("Request failed with {} caused by {}", exception.getClass().getName(), root.getClass().getName());
            return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(ApiError.of(status, status.getReasonPhrase()));
        }
        String message = exception instanceof ResponseStatusException reason && reason.getReason() != null
                ? reason.getReason() : status.getReasonPhrase();
        return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(ApiError.of(status, message));
    }
}
