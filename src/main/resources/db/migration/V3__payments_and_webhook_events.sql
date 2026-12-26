CREATE TABLE webhook_events (
    event_id varchar(128) PRIMARY KEY CHECK (btrim(event_id) <> ''),
    event_type varchar(64) NOT NULL CHECK (event_type = 'payment.succeeded'),
    order_id uuid NOT NULL REFERENCES orders(id),
    processed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    payload_fingerprint varchar(64) NOT NULL CHECK (length(payload_fingerprint) = 64)
);
CREATE INDEX webhook_order ON webhook_events(order_id);

CREATE TABLE payments (
    id uuid PRIMARY KEY,
    order_id uuid NOT NULL UNIQUE REFERENCES orders(id),
    event_id varchar(128) NOT NULL UNIQUE REFERENCES webhook_events(event_id),
    amount numeric(14,2) NOT NULL CHECK (amount > 0 AND amount <> 'NaN'),
    status varchar(16) NOT NULL CHECK (status = 'SUCCEEDED'),
    verified_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
