CREATE TABLE dispatch_jobs (
    order_id uuid PRIMARY KEY REFERENCES orders(id),
    state varchar(16) NOT NULL DEFAULT 'WAITING' CHECK (state IN ('WAITING','OFFERED','ASSIGNED','FAILED')),
    round integer NOT NULL DEFAULT 1 CHECK (round > 0),
    next_attempt timestamptz NOT NULL DEFAULT clock_timestamp(),
    next_publish timestamptz NOT NULL DEFAULT (clock_timestamp() + interval '10 seconds'),
    last_failure varchar(32)
);
CREATE INDEX dispatch_due ON dispatch_jobs (next_attempt, order_id) WHERE state = 'WAITING';
CREATE INDEX dispatch_publish ON dispatch_jobs (next_publish, order_id) WHERE state = 'WAITING';

CREATE TABLE dispatch_offers (
    id uuid PRIMARY KEY,
    order_id uuid NOT NULL REFERENCES orders(id),
    rider_id uuid NOT NULL REFERENCES riders(id),
    status varchar(16) NOT NULL CHECK (status IN ('PENDING','ACCEPTED','EXPIRED','CANCELLED')),
    round integer NOT NULL CHECK (round > 0),
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
    accepted_at timestamptz,
    CHECK ((status = 'ACCEPTED') = (accepted_at IS NOT NULL)),
    CHECK (accepted_at IS NULL OR (accepted_at >= created_at AND accepted_at < expires_at)),
    UNIQUE (order_id, round, rider_id),
    UNIQUE (id, order_id, rider_id)
);
CREATE UNIQUE INDEX pending_order ON dispatch_offers(order_id) WHERE status = 'PENDING';
CREATE INDEX pending_rider ON dispatch_offers(rider_id, expires_at) WHERE status = 'PENDING';
CREATE INDEX offer_expiry ON dispatch_offers(expires_at, id) WHERE status = 'PENDING';

CREATE TABLE assignments (
    id uuid PRIMARY KEY,
    order_id uuid NOT NULL UNIQUE REFERENCES orders(id),
    rider_id uuid NOT NULL REFERENCES riders(id),
    offer_id uuid NOT NULL UNIQUE,
    assigned_at timestamptz NOT NULL,
    released_at timestamptz CHECK (released_at >= assigned_at),
    FOREIGN KEY (offer_id, order_id, rider_id) REFERENCES dispatch_offers(id, order_id, rider_id)
);
CREATE INDEX active_assignment_rider ON assignments(rider_id) WHERE released_at IS NULL;

INSERT INTO dispatch_jobs(order_id)
SELECT id FROM orders WHERE status = 'READY';
