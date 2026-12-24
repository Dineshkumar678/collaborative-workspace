CREATE TYPE document_role AS ENUM ('viewer', 'commenter', 'editor');

CREATE TABLE share_links (
    id UUID PRIMARY KEY,
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    token_hash BYTEA NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    role document_role NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX share_links_document_idx ON share_links (document_id);

CREATE TABLE document_access (
    user_id UUID NOT NULL REFERENCES users(id),
    link_id UUID NOT NULL REFERENCES share_links(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, link_id)
);
