CREATE TABLE comment_threads (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  start_anchor BYTEA NOT NULL,
  end_anchor BYTEA NOT NULL,
  original_text TEXT NOT NULL,
  is_resolved BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX comment_threads_document_idx ON comment_threads(document_id);
CREATE TABLE comments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  thread_id BIGINT NOT NULL REFERENCES comment_threads(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users(id),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000 AND body ~ '[^[:space:]]'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX comments_thread_idx ON comments(thread_id,id);
