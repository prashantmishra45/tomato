package com.tomatolive.payment;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import java.math.BigDecimal;
import java.util.UUID;

@Repository
class PaymentRepository {
    private final JdbcTemplate db;

    PaymentRepository(JdbcTemplate db) {
        this.db = db;
    }

    boolean claim(PaymentEvent event, String fingerprint) {
        return db.update("""
                INSERT INTO webhook_events(event_id, event_type, order_id, payload_fingerprint)
                VALUES (?, ?, ?, ?) ON CONFLICT (event_id) DO NOTHING
                """, event.id(), event.type(), event.data().orderId(), fingerprint) == 1;
    }

    void insert(UUID orderId, String eventId, BigDecimal amount) {
        db.update("""
                INSERT INTO payments(id, order_id, event_id, amount, status)
                VALUES (?, ?, ?, ?, 'SUCCEEDED')
                """, UUID.randomUUID(), orderId, eventId, amount);
    }
}
