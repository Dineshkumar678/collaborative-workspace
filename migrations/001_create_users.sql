CREATE TABLE users (
    id UUID PRIMARY KEY,
    display_name VARCHAR(48) NOT NULL CHECK (display_name ~ '[^[:space:]]'),
    session_hash TEXT,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((session_hash IS NULL) = (expires_at IS NULL))
);

CREATE UNIQUE INDEX users_display_name_unique ON users (LOWER(TRIM(display_name)));
