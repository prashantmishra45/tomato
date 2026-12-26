package com.tomatolive.order;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import java.sql.Timestamp;
import java.util.UUID;

@Repository
class OrderOutbox {
    private final JdbcTemplate db;

    OrderOutbox(JdbcTemplate db) { this.db = db; }

    void ready(Order order) {
        db.update("INSERT INTO dispatch_jobs(order_id) VALUES (?)", order.id());
        UUID eventId = UUID.randomUUID();
        db.update("""
                INSERT INTO outbox_events(id, aggregate_type, aggregate_id, event_type, payload, created_at)
                VALUES (?, 'ORDER', ?, 'ORDER_READY',
                    jsonb_build_object('event_id', ?, 'event_type', 'ORDER_READY', 'order_id', ?, 'occurred_at', ?), ?)
                """, eventId, order.id(), eventId, order.id(), order.updatedAt().toString(),
                Timestamp.from(order.updatedAt()));
    }
}
