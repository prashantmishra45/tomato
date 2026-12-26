package com.tomatolive.dispatch;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;

@Component
class DispatchStore {
    record Job(UUID order, int round) {}
    record Offer(UUID id, UUID order, UUID rider, OfferStatus status, Instant expiry) {}
    record RiderSlots(int capacity, int active) {}
    final JdbcTemplate db;

    DispatchStore(JdbcTemplate db) { this.db = db; }

    Instant now() {
        return db.queryForObject("select clock_timestamp()", Timestamp.class).toInstant();
    }

    Optional<Job> due(UUID order) {
        return db.query("""
                select order_id, round from dispatch_jobs where order_id=? and state='WAITING'
                and next_attempt <= statement_timestamp()
                """, (rs, n) -> new Job(rs.getObject(1, UUID.class), rs.getInt(2)), order).stream().findFirst();
    }

    void state(UUID order, String state, String failure) {
        db.update("update dispatch_jobs set state=?, last_failure=? where order_id=?", state, failure, order);
    }

    void retry(UUID order, int delay, boolean nextRound, String failure) {
        db.update("""
                update dispatch_jobs set state='WAITING', last_failure=?, round=round+?,
                next_attempt=clock_timestamp()+?*interval '1 second', next_publish=clock_timestamp()+?*interval '1 second'
                where order_id=?
                """, failure, nextRound ? 1 : 0, delay, delay, order);
    }

    List<UUID> attempted(Job job) {
        return db.queryForList("select rider_id from dispatch_offers where order_id=? and round=?",
                UUID.class, job.order(), job.round());
    }

    boolean alreadyOffered(Job job, UUID rider) {
        return Boolean.TRUE.equals(db.queryForObject("""
                select exists(select 1 from dispatch_offers where order_id=? and round=? and rider_id=?)
                """, Boolean.class, job.order(), job.round(), rider));
    }

    Optional<RiderSlots> lockRider(UUID rider) {
        return db.query("""
                select r.capacity, r.active_assignments from riders r join users u on u.id=r.id
                where r.id=? and u.role='RIDER' for update of r
                """, (rs, n) -> new RiderSlots(rs.getInt(1), rs.getInt(2)), rider).stream().findFirst();
    }

    int pending(UUID rider, Instant at) {
        return db.queryForObject("""
                select count(*) from dispatch_offers where rider_id=? and status='PENDING' and expires_at>?
                """, Integer.class, rider, Timestamp.from(at));
    }

    Map<UUID, Integer> pendingCounts(List<UUID> riders) {
        if (riders.isEmpty()) return Map.of();
        var counts = new HashMap<UUID, Integer>();
        for (int start = 0; start < riders.size(); start += 256) {
            UUID[] batch = riders.subList(start, Math.min(riders.size(), start + 256)).toArray(UUID[]::new);
            db.query(con -> {
                var ps = con.prepareStatement("""
                        select rider_id, count(*)::int from dispatch_offers
                        where rider_id = any(?) and status='PENDING' and expires_at > clock_timestamp()
                        group by rider_id
                        """);
                ps.setArray(1, con.createArrayOf("uuid", batch));
                return ps;
            }, rs -> {
                counts.put(rs.getObject(1, UUID.class), rs.getInt(2));
            });
        }
        return counts;
    }

    void issue(Job job, UUID rider, Instant at, int seconds) {
        db.update("""
                insert into dispatch_offers(id,order_id,rider_id,status,round,created_at,expires_at)
                values (?,?,?,'PENDING',?,?,?)
                """, UUID.randomUUID(), job.order(), rider, job.round(), Timestamp.from(at),
                Timestamp.from(at.plusSeconds(seconds)));
        state(job.order(), "OFFERED", null);
    }

    Optional<Offer> offer(UUID id, boolean lock) {
        return db.query("select * from dispatch_offers where id=?" + (lock ? " for update" : ""),
                (rs, n) -> new Offer(id, rs.getObject("order_id", UUID.class), rs.getObject("rider_id", UUID.class),
                        OfferStatus.valueOf(rs.getString("status")), rs.getTimestamp("expires_at").toInstant()),
                id).stream().findFirst();
    }

    List<UUID> expired(int limit) {
        return db.queryForList("""
                select id from dispatch_offers where status='PENDING' and expires_at<=statement_timestamp()
                order by expires_at,id limit ?
                """, UUID.class, limit);
    }
}
