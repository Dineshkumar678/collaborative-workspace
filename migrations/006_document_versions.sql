CREATE TABLE document_versions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  snapshot_data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  label VARCHAR(120),
  created_by UUID REFERENCES users(id),
  restored_from_id BIGINT REFERENCES document_versions(id),
  CHECK ((label IS NULL AND created_by IS NULL AND restored_from_id IS NULL)
    OR (label IS NOT NULL AND char_length(trim(label)) > 0 AND created_by IS NOT NULL AND restored_from_id IS NULL)
    OR (label IS NULL AND created_by IS NOT NULL AND restored_from_id IS NOT NULL))
);
CREATE INDEX document_versions_document_idx ON document_versions(document_id,id DESC);
