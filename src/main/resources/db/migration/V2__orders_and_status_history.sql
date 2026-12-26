CREATE TABLE orders (
    id uuid PRIMARY KEY,
    customer_id uuid NOT NULL REFERENCES users(id),
    restaurant_id uuid NOT NULL REFERENCES restaurants(id),
    pickup_lat double precision NOT NULL CHECK (pickup_lat BETWEEN -90 AND 90),
    pickup_lng double precision NOT NULL CHECK (pickup_lng BETWEEN -180 AND 180),
    delivery_lat double precision NOT NULL CHECK (delivery_lat BETWEEN -90 AND 90),
    delivery_lng double precision NOT NULL CHECK (delivery_lng BETWEEN -180 AND 180),
    total numeric(14,2) NOT NULL CHECK (total > 0 AND total <> 'NaN'),
    status varchar(16) NOT NULL CHECK (status IN ('PLACED','ACCEPTED','READY','PICKED_UP','DELIVERED','CANCELLED')),
    payment_status varchar(16) NOT NULL CHECK (payment_status IN ('PENDING','SUCCEEDED')),
    idempotency_key varchar(128) NOT NULL CHECK (btrim(idempotency_key) <> ''),
    fingerprint varchar(64) NOT NULL CHECK (length(fingerprint) = 64),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (customer_id, idempotency_key),
    CHECK (status IN ('PLACED','CANCELLED') OR payment_status = 'SUCCEEDED')
);
CREATE INDEX orders_restaurant_status ON orders(restaurant_id, status);
CREATE INDEX orders_customer_created ON orders(customer_id, created_at DESC);

CREATE TABLE order_status_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id uuid NOT NULL REFERENCES orders(id),
    previous_status varchar(16) CHECK (previous_status IN ('PLACED','ACCEPTED','READY','PICKED_UP','DELIVERED','CANCELLED')),
    new_status varchar(16) NOT NULL CHECK (new_status IN ('PLACED','ACCEPTED','READY','PICKED_UP','DELIVERED','CANCELLED')),
    actor_id uuid REFERENCES users(id),
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (order_id, new_status)
);
CREATE INDEX history_order_time ON order_status_history(order_id, occurred_at);
