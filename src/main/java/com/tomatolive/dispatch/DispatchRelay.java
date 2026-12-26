package com.tomatolive.dispatch;

import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.UUID;

@Service
class DispatchRelay {
    private record Event(UUID id, UUID order) {}
    private final DispatchStore store;
    private final DispatchQueue queue;
    private final TransactionTemplate tx;

    DispatchRelay(DispatchStore store, DispatchQueue queue, TransactionTemplate tx) {
        this.store = store;
        this.queue = queue;
        this.tx = tx;
    }

    boolean publishOne() {
        return Boolean.TRUE.equals(tx.execute(status -> {
            var events = store.db.query("""
                    select id,aggregate_id from outbox_events where published_at is null
                    and aggregate_type='ORDER' and event_type='ORDER_READY'
                    order by created_at,id limit 1 for update skip locked
                    """, (rs, n) -> new Event(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)));
            if (events.isEmpty()) return false;
            var event = events.getFirst();
            queue.publish(event.id(), event.order());
            store.db.update("update outbox_events set published_at=clock_timestamp() where id=?", event.id());
            return true;
        }));
    }

    boolean recoverOne() {
        return Boolean.TRUE.equals(tx.execute(status -> {
            // Only the scheduling row is locked here. This transaction never acquires business locks.
            var jobs = store.db.queryForList("""
                    select order_id from dispatch_jobs where state='WAITING' and next_attempt<=statement_timestamp()
                    and next_publish<=statement_timestamp() order by next_publish,order_id
                    limit 1 for update skip locked
                    """, UUID.class);
            if (jobs.isEmpty()) return false;
            var order = jobs.getFirst();
            queue.publish(order, order);
            store.db.update("""
                    update dispatch_jobs set next_publish=clock_timestamp()+interval '10 seconds' where order_id=?
                    """, order);
            return true;
        }));
    }
}
