-- Run against the isolated database after all requests have completed.
WITH events AS (
    SELECT rider_id, assigned_at AS at, 1 AS delta FROM assignments
    UNION ALL SELECT rider_id, released_at, -1 FROM assignments WHERE released_at IS NOT NULL
), occupancy AS (
    SELECT rider_id, SUM(SUM(delta)) OVER (PARTITION BY rider_id ORDER BY at) AS slots
    FROM events GROUP BY rider_id, at
), reservation_events AS (
    SELECT rider_id,created_at AS at,1 AS delta FROM dispatch_offers
    UNION ALL
    SELECT f.rider_id,coalesce(a.released_at,f.expires_at),-1 FROM dispatch_offers f
    LEFT JOIN assignments a ON a.offer_id=f.id
), reservations AS (
    SELECT rider_id,SUM(SUM(delta)) OVER (PARTITION BY rider_id ORDER BY at) AS slots
    FROM reservation_events GROUP BY rider_id,at
), timings AS (
    SELECT h.order_id, extract(epoch FROM min(f.created_at)-h.occurred_at)*1000 AS offer_ms,
           extract(epoch FROM a.assigned_at-h.occurred_at)*1000 AS assignment_ms
    FROM order_status_history h JOIN dispatch_offers f ON f.order_id=h.order_id
    JOIN assignments a ON a.order_id=h.order_id WHERE h.new_status='READY'
    GROUP BY h.order_id,h.occurred_at,a.assigned_at
)
SELECT json_build_object(
  'delivered',(SELECT count(*) FROM orders WHERE status='DELIVERED'),
  'assignments',(SELECT count(*) FROM assignments),
  'duplicates',(SELECT count(*)-count(DISTINCT order_id) FROM assignments),
  'capacity_violations',(SELECT count(*) FROM occupancy JOIN riders ON riders.id=rider_id WHERE slots>capacity),
  'max_active_per_rider',(SELECT coalesce(max(slots),0) FROM occupancy),
  'reservation_violations',(SELECT count(*) FROM reservations JOIN riders ON riders.id=rider_id WHERE slots>capacity),
  'negative_counts',(SELECT count(*) FROM riders WHERE active_assignments<0),
  'accepted_expired',(SELECT count(*) FROM dispatch_offers WHERE accepted_at>=expires_at),
  'wrong_deadlines',(SELECT count(*) FROM dispatch_offers WHERE expires_at-created_at<>interval '30 seconds'),
  'unreleased',(SELECT count(*) FROM assignments WHERE released_at IS NULL),
  'occupied',(SELECT count(*) FROM riders WHERE active_assignments<>0),
  'pending',(SELECT count(*) FROM dispatch_offers WHERE status='PENDING'),
  'stranded',(SELECT count(*) FROM orders o LEFT JOIN dispatch_jobs j ON j.order_id=o.id
              WHERE o.status<>'DELIVERED' OR j.state IS DISTINCT FROM 'ASSIGNED'),
  'latency_samples',(SELECT count(*) FROM timings),
  'ready_to_offer_ms',(SELECT percentile_disc(ARRAY[0.5,0.95,0.99]) WITHIN GROUP (ORDER BY offer_ms) FROM timings),
  'ready_to_assignment_ms',(SELECT percentile_disc(ARRAY[0.5,0.95,0.99]) WITHIN GROUP (ORDER BY assignment_ms) FROM timings)
);
