CREATE TABLE document_updates (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  update_data BYTEA NOT NULL
);
CREATE INDEX document_updates_document_idx ON document_updates(document_id, id);
