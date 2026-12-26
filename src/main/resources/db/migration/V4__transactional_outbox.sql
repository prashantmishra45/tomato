CREATE TABLE outbox_events (
    id uuid PRIMARY KEY,
    aggregate_type varchar(32) NOT NULL,
    aggregate_id uuid NOT NULL,
    event_type varchar(64) NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    published_at timestamptz
);
CREATE UNIQUE INDEX one_ready_per_order ON outbox_events(aggregate_id)
    WHERE aggregate_type = 'ORDER' AND event_type = 'ORDER_READY';
CREATE INDEX unpublished_events ON outbox_events(created_at, id) WHERE published_at IS NULL;
