CREATE TABLE users (
    id uuid PRIMARY KEY,
    email varchar(254) NOT NULL UNIQUE CHECK (email = lower(email)),
    password_hash varchar(60),
    role varchar(16) NOT NULL CHECK (role IN ('CUSTOMER','RESTAURANT','RIDER','ADMIN')),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (password_hash IS NOT NULL OR role <> 'ADMIN')
);

CREATE TABLE restaurants (
    id uuid PRIMARY KEY REFERENCES users(id),
    lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
    lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE riders (
    id uuid PRIMARY KEY REFERENCES users(id),
    capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 20),
    active_assignments integer NOT NULL DEFAULT 0 CHECK (active_assignments BETWEEN 0 AND capacity),
    seed_lat double precision CHECK (seed_lat BETWEEN -90 AND 90),
    seed_lng double precision CHECK (seed_lng BETWEEN -180 AND 180),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((seed_lat IS NULL) = (seed_lng IS NULL))
);
