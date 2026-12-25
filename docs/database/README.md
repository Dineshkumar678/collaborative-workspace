# PostgreSQL architecture

Migration 004 adds document_updates with a BIGINT identity, document foreign key with cascading deletion, binary Yjs update and an index on (document_id, id). The application inserts each accepted update in the same statement that advances the document timestamp.

[Handbook](../README.md) · [Access examples](../access/README.md) · [Compaction and restore](../sync/README.md)

## What exists

[001](../../migrations/001_create_users.sql) creates `users` and its unique name index. [002](../../migrations/002_create_documents.sql) creates `documents` with an owner reference and lookup index. Migration 003 creates share_links and document_access for dashboard access checks. Four business tables remain planned. The runner tracks versions in `schema_migrations`. Existing `workspace_users` rows are left untouched.

## Fresh schema

**Decision 061.** The existing accounts are disposable test data. Start the UUID-based schema empty, without copying accounts or sessions from `workspace_users`. This is a one-time transition. Subsequent releases preserve data and apply pending migrations only.

Keep ordered migration files in Git. Each database tracks its own successful versions in a migration history table, separate from the eight application tables. Local Docker, CI and Cloud SQL use the same files. A fresh database runs them all. Once a shared environment has applied a file, make later changes in a new file so every environment receives them.

## One transaction per migration

**Decision 062.** For each pending migration, begin a transaction, apply its changes and insert its history entry on the same connection. Commit both together. If a statement fails, roll back that migration, stop the run and block deployment of the new application version. Leave earlier commits intact.

For example, if 003 fails after 001 and 002 commit, the database retains 001 and 002. There is no history entry or partial schema change from 003. Migration 004 waits. After the cause is fixed, the next run starts at 003 and proceeds to 004 only if 003 succeeds. A further run finds nothing pending.

This approach assumes the SQL operations support transactions.

## Migration library

**Decision 063.** Use an existing library to run migrations. Building and testing our own runner with `pg` would take time away from collaborative editing. We still write and review the schema changes. The library should order pending files, track successful versions and prevent simultaneous runs against the same database.

**Decision 064.** Use [node-pg-migrate](https://salsita.github.io/node-pg-migrate/) to run schema migrations. Keep `pg` for application queries. The [runner](../../server/migrate.ts) is included in production dependencies.

Keep locking enabled. For decision 062, explicitly use [`singleTransaction: false` in the API](https://salsita.github.io/node-pg-migrate/api) or [`--no-single-transaction` in the CLI](https://salsita.github.io/node-pg-migrate/cli). Keep each migration transactional. Confirm that a failed file rolls back along with its history entry using the [failure and retry check](../testing/README.md#proposed-checks-as-features-land).

## Migration file format

**Decision 065.** Write versioned migrations as plain PostgreSQL in `.sql` files. Reading the exact statements makes it easier to learn PostgreSQL and explain our schema in an interview. For example, the unique index on `LOWER(TRIM(display_name))` shows directly why Dinesh and dinesh cannot claim separate accounts. The runner still handles ordering, history, locking and one transaction per migration.

| Option | Benefit | Trade-off |
| --- | --- | --- |
| A · [Raw SQL](https://salsita.github.io/node-pg-migrate/migration-loading-strategies) | The reviewer can read the exact PostgreSQL expression and constraints in the file | The author must plan how to correct a committed change |
| B · [TypeScript builder](https://salsita.github.io/node-pg-migrate/) | Typed helpers catch some invalid options, enable reuse and can infer reverse steps for reversible operations | The team learns the builder API and still needs PostgreSQL tests for expressions and data constraints |

The [Docker build context](../../.dockerignore) includes the SQL files. The [runtime image](../../Dockerfile) copies them into `/app/migrations`. Launch the server from the project root so the runner can resolve the migrations directory.

## After a migration commits

**Decision 066.** Use forward-only migrations. If a file fails before commit, [roll back that file and retry](#one-transaction-per-migration) after fixing the cause. If the file committed successfully and we discover a mistake later, keep the original file and history entry intact. Add a new, ordered SQL migration to correct the schema. We avoid writing and testing separate down scripts.

Suppose 002 created `documents` with a 50-character title limit and Priya already saved a document. Migration 003 can widen the limit to the agreed 255 characters while preserving her row. Dropping and recreating the table would lose her document. A corrective migration can recreate a column but cannot recover its deleted values on its own.

## Migration timing

**Decision 067.** [Server startup](../../server/main.ts) waits for [node-pg-migrate](../../server/migrate.ts) before Express accepts requests. This keeps local setup to one Compose command. The application database role needs schema privileges. Each restart checks the history. A concurrent starter waits for the migration advisory lock and then checks what remains.

A failure prevents that process from listening. Earlier commits survive. Changes must remain compatible with any older version still serving traffic. A separate release step could isolate schema permissions in future.

## Target relationships

All eight table designs are agreed. The sections below describe the target schema. The first four are implemented.

```text
users ──owns─────────────< documents ──< share_links ──< document_access >── users
                               │
                               ├──< document_updates
                               ├──< document_versions ── optional creator → users
                               │          └── restored_from_id → earlier document_versions row
                               └──< comment_threads ──< comments
```

Read `──<` as one-to-many. Generate UUIDv7 IDs in the backend and store them as PostgreSQL UUIDs. Their time ordering is useful for locality. They carry no authority. Use timezone-aware timestamps. A creation default of `now()` does not update a timestamp on later writes.

## 1. users

| Column | Type and rules |
| --- | --- |
| `id` | UUIDv7 primary key |
| `display_name` | VARCHAR(48), required, nonblank |
| `session_hash` | TEXT, nullable SHA-256 hex digest |
| `expires_at` | TIMESTAMPTZ, nullable, paired with session_hash |
| `created_at`, `updated_at` | TIMESTAMPTZ, required, default now(), backend maintains updated_at |

Use a unique expression index on `LOWER(TRIM(display_name))`. It indexes the comparison value while preserving the user's original spelling. Keep NFKC normalization, trimming, repeated-space collapse and validation at the API. Test case folding with the actual database locale. Do not add normalized-name or colour columns. One active session per user fits here.

**Session transition.** The parser accepts a UUIDv7 and a random token. Legacy cookies lead to sign-in. On a name conflict the database returns the existing ID and spelling when a claim succeeds. An active session blocks the claim.

## 2. documents

| Column | Type and rules |
| --- | --- |
| `id` | UUIDv7 primary key |
| `title` | VARCHAR(255), required, nonblank, default `Untitled document`. Duplicates allowed |
| `owner_id` | UUID, required foreign key to users.id |
| `created_at`, `updated_at` | TIMESTAMPTZ, required, default now() |

The [creation flow](../backend/README.md#first-version) inserts one metadata row here. Both the updates and versions tables start with zero rows for that document. The owner alone may rename or confirm hard deletion. Delete dependent document data and notify open clients. Update `updated_at` in the transaction that accepts an edit, renames or restores. Comments, sharing and automatic saves leave it alone. Ownership is independent of all links.

## 3. share_links

| Column | Type and rules |
| --- | --- |
| `id` | UUIDv7 primary key |
| `document_id` | UUID, required foreign key to documents.id, ON DELETE CASCADE |
| `token_hash` | BYTEA, unique, required, `octet_length(token_hash) = 32` |
| `role` | Required `document_role` enum ordered `viewer < commenter < editor` |
| `created_at` | TIMESTAMPTZ, required, default now() |

Index `(document_id)` for listing and deletion. The unique digest already has an index. Multiple links for a document may grant the same role. The [sharing API](../backend/README.md#sharing-link-roles) sets the role only at creation. The enum limits allowed values but cannot prevent later updates by itself. No plaintext token, expiry, revocation history or unique document-role pair. Revoke by deleting the link. A raw SHA-256 digest occupies 32 payload bytes versus 64 hex characters. The existing session digest remains text.

PostgreSQL enum ordering allows `MAX(role)` over this user's joined links for this document. The role list is small and fixed. A text check would need a separate precedence rule. A roles table adds a join and flexibility we do not currently need.

## 4. document_access

| Column | Type and rules |
| --- | --- |
| `user_id` | UUID, required foreign key to users.id |
| `link_id` | UUID, required foreign key to share_links.id, ON DELETE CASCADE |

Composite primary key `(user_id, link_id)`. A repeated join uses `ON CONFLICT DO NOTHING` after checking that the link exists. One row per user and link preserves separate grants. Derive document and role by joining through the link. No surrogate key, joined_at or cached role.

**Index trade-off.** In an index ordered `(user, link)`, the keys `(1,1), (1,2), (2,1), (2,2)` place a user's entries together. Entries for link 2 are scattered. On PostgreSQL 16 a link-only search can require a full scan. We considered a separate link_id index and deferred it for this small demo. Revisit if revocation becomes slow. The foreign key itself does not create that index.

## 5. document_updates

| Column | Type and rules |
| --- | --- |
| `id` | BIGINT GENERATED ALWAYS AS IDENTITY, primary key |
| `document_id` | UUID, required foreign key to documents.id, ON DELETE CASCADE |
| `update_data` | BYTEA, required binary Yjs update |

Add a B-tree on `(document_id, id)` for document reads and ranges. Its leading column also supports document deletion. The global ID can have gaps and does not establish commit order. These rows exist until compaction. No timestamp, user ID or per-edit audit. A single sync message can contain edits from multiple origins.

## 6. document_versions

**Design agreed.** Binary payload and timestamp names are working names.

| Column | Planned rule |
| --- | --- |
| `id` | BIGINT identity primary key. Global internal identifier, no per-document counter |
| `document_id` | UUID reference to the parent document. Remove history on document deletion |
| `snapshot_data` | Required BYTEA with independently loadable, full Yjs state |
| `created_at` | Required TIMESTAMPTZ for the history display |
| `label` | Nonblank label for a manual save only |
| `created_by` | Nullable UUID reference to users.id for the actor who saved or restored |
| `restored_from_id` | Nullable BIGINT self-reference to the selected older version of this document |

| Meaning | label | created_by | restored_from_id |
| --- | --- | --- | --- |
| Automatic | null | null | null |
| Manual | Required | Saving user | null |
| Restoration | null | Restoring user | Source version ID |

Derive type from these fields. Keep history when restoring. The **new restoration row's ID** identifies the restore event. The source ID can repeat. No version_type, last_update_id or generation column. Atomic compaction under the same document lock as every writer replaces a durable update watermark.

### History ordering and indexes

**Agreed · decision 028.** Use one secondary B-tree on `(document_id, id DESC)` in addition to the primary key. Fetch one document's history newest first. On reconnect, use the same ordering with `restored_from_id IS NOT NULL` and take the first match.

Use the version ID for ordering and display `created_at`. Two saves can have the same timestamp, especially when preserving the current state and then restoring in one transaction. Insert the preserved state first and the restoration second. For this order to be reliable, every version writer must acquire the same document lock before generating IDs, use the default sequence cache of one and hold the lock through commit. Identity values alone give no general commit-order guarantee.

The latest restore lookup may scan every version of a document that has never been restored. We expect small histories, so we accept that cost. Revisit a partial index containing only restoration rows if reconnect measurements show a bottleneck.

For example, if D1 has versions 105 (manual), 120 (restored from 105) and 121 (automatic), history starts at 121. The restore marker remains 120. A document with no restores has an empty marker.

PostgreSQL 16 references · [Ordering and LIMIT](https://www.postgresql.org/docs/16/indexes-ordering.html), [partial indexes](https://www.postgresql.org/docs/16/indexes-partial.html) and [sequence caching](https://www.postgresql.org/docs/16/sql-createsequence.html).

### Valid version fields

**Agreed · decision 029.** The backend validates each save and returns a clear error. One PostgreSQL `CHECK` independently enforces the three combinations in the table above, including for direct database writes. Use explicit null checks and reject blank manual labels. Keep both layers consistent when changing these rules.

For example, a version with both a label and a restore source is ambiguous. A manual save without a creator loses attribution. Reject both. The check concerns fields within a single row.

### Restore source document

**Agreed · decision 030.** Use a single-column foreign key from `restored_from_id` to `document_versions.id`. PostgreSQL verifies that the source exists. The backend enforces the same-document rule.

Within the restore transaction, verify the actor is an owner or editor of the target document. Load the source by both target document ID and requested version ID. If version 105 belongs to D2, looking up (D1, 105) must return no row. Reject the restore before reading another document's content, writing a new version or notifying editors.

We chose this simpler relationship over a composite foreign key. A direct database write could still create a cross-document reference. Keep the scoped lookup in every restore path and test it even when the caller owns both documents.

## Discussion storage

**Agreed · decision 031 · screen 4.** One `comment_threads` row represents a discussion. Every message in that discussion has its own `comments` row linked by `comments.thread_id` to `comment_threads.id`. Keep discussions outside editor-writable Yjs content.

For example, Priya highlights “launch date” and asks “Is Friday confirmed?” Dinesh replies “Yes.” Rahul adds “I’ll inform the team.” That produces one thread and three messages. Resolving the thread closes the conversation. Deleting the whole passage leaves the quote and all three messages accessible as an orphaned discussion.

The two-table design avoids special field rules for opening comments and replies. It adds a join. Create the thread and its first message in one transaction so a failed first message cannot leave an empty thread.

## 7. comment_threads

**Design agreed.** The thread owns the document reference, selection anchors, original quote and resolution state.

| Column | Planned definition |
| --- | --- |
| `id` | BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY |
| `document_id` | UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE |
| `start_anchor` | BYTEA NOT NULL |
| `end_anchor` | BYTEA NOT NULL |
| `original_text` | TEXT NOT NULL |
| `is_resolved` | BOOLEAN NOT NULL DEFAULT FALSE |

### Discussion cleanup

**Agreed · decision 045.** After the owner confirms deletion, the server verifies ownership and deletes the document. Both foreign keys use `ON DELETE CASCADE`. PostgreSQL removes the dependent rows in the same transaction.

1. Deleting a row from `documents` removes its threads through `comment_threads.document_id`.
2. Removing those threads removes their opening messages and replies through `comments.thread_id`.

For example, deleting D1 removes its two threads and five messages. D2 and its discussions remain intact, even if the same people contributed to both. User accounts survive. Rolling the deletion back restores the document and its discussions together.

Deleting highlighted text leaves the conversation intact under the [orphaned thread rule](#orphaned-threads). Resolving a thread also preserves its messages.

### Index for document threads

**Agreed · decision 046.** Use one secondary B-tree on `comment_threads (document_id)`. The server can locate the discussions for one document and filter those rows by `is_resolved` when the panel requests only open threads.

We expect few discussions per document. A composite index on `(document_id, is_resolved)` would also need maintenance when a thread changes status. Revisit it if measurements show that filtering many resolved threads slows down the panel.

The same document index helps PostgreSQL find dependent threads during [cascading deletion](#discussion-cleanup). The [comments index](#index-for-thread-lookups) on `(thread_id, id)` supports the second step.

### Thread identifier

**Agreed · decision 043.** PostgreSQL generates the thread ID. Each opening comment and reply references its thread.

| Column | Planned definition |
| --- | --- |
| `comment_threads.id` | BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY |
| `comments.thread_id` | BIGINT NOT NULL REFERENCES comment_threads(id) ON DELETE CASCADE |

Insert the thread and use its returned ID for the opening comment in the same transaction. For example, thread 101 can contain messages 501, 502 and 503. All three carry `thread_id = 101` and have their own distinct `comments.id` values.

BIGINT keeps the reference and the thread lookup index compact. We have no requirement to create a thread ID offline. Verify that each requested thread belongs to the document and that the user has access.

### Storing the selection

**Agreed · decision 032.** Store both [Yjs relative positions](https://docs.yjs.dev/api/relative-positions) on the thread. The original quote remains available even when all of the selected text disappears.

| Column | Type | Purpose |
| --- | --- | --- |
| `start_anchor` | BYTEA NOT NULL | Binary Yjs relative position at the start of the selection |
| `end_anchor` | BYTEA NOT NULL | Binary Yjs relative position at the end of the selection |
| `original_text` | TEXT NOT NULL | Exact text selected when the thread was created |

Two binary columns follow the same storage convention as Yjs updates and snapshots. Each endpoint is independently required. A single JSONB object would be easier to inspect, but its fields would need separate validation. Non-null bytes still need to decode into valid relative positions.

Resolve each endpoint against the current Yjs document to find the highlight. The same phrase can occur twice, so searching for the quote alone could select the wrong passage. Boundary behaviour and detection of full replacement are still open.

### Thread resolution

**Agreed · decision 033.** Use `is_resolved BOOLEAN NOT NULL DEFAULT FALSE`. A new discussion starts open. Resolving it sets the flag to true and preserves the quote and all messages. The assignment does not require a resolution time, so omit `resolved_at`. See [resolution permissions](../access/README.md#thread-resolution-permissions) for the agreed role and authorship checks.

### Orphaned threads

**Agreed · decision 034.** Derive orphaned status from the stored anchors and the current Yjs document. Omit `is_orphaned`. This avoids a separate database write to keep a flag current. A query on the thread table alone cannot determine this status.

Evaluate the anchors once the document has loaded. Reevaluate after relevant edits, offline merges and restores. An unloaded document is insufficient evidence that a passage disappeared.

If Priya comments on CD in ABCDE, deleting C leaves the highlight on D. Deleting D as well marks the thread orphaned. Preserve the original quote CD, every message and the existing `is_resolved` value. An orphaned discussion can still be open.

**Open edge case.** A complete replacement may leave a nonempty range between anchors. A changed quote alone also cannot distinguish partial edits from full replacement. The exact detection rule for that case remains open.

### Thread starter

**Agreed · decision 036.** The author of the opening comment is the thread starter. Omit `comment_threads.created_by`. For a Commenter, the server uses that original author's user ID when checking [resolution permissions](../access/README.md#thread-resolution-permissions).

Priya opens a thread and Rahul replies. Priya remains the starter regardless of display order or which messages appear on the current page. The server selects the [lowest comment ID for that thread](#identifying-the-opening-comment), even when timestamps tie. If the opener cannot be established, deny the author-based permission instead of granting it to a reply author.

## 8. comments

**Design agreed.** Each row stores one message, including the opening comment. The [thread foreign key](#discussion-cleanup) carries document deletion through to all its messages.

| Column | Planned definition |
| --- | --- |
| `id` | BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY |
| `thread_id` | BIGINT NOT NULL REFERENCES comment_threads(id) ON DELETE CASCADE |
| `author_id` | UUID NOT NULL REFERENCES users(id) |
| `body` | TEXT NOT NULL, 1–2,000 characters after trimming |
| `created_at` | TIMESTAMPTZ NOT NULL DEFAULT now() |

### Individual comment deletion

**Agreed · decision 037.** Keep each opening comment and all replies for the life of the document. No role has an individual comment deletion action. The assignment calls for replying and resolving, so we can omit deletion permissions and placeholder messages.

Resolving a thread preserves its messages. Removing the selected text [orphans the thread](#orphaned-threads) and preserves the original quote. Hard deletion of the parent document still removes all its threads and messages.

### Identifying the opening comment

**Agreed · decision 038.** Use `id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY` on `comments`. Filter by the requested thread, then use `ORDER BY id ASC LIMIT 1` to identify the opening message. Omit `is_opening`. The lookup is independent of timestamps, display order and pagination.

1. Create the thread and opening comment in one transaction. Roll back both if either insert fails.
2. Before allocating a reply ID, verify that the thread exists and its creation transaction has committed. Use the default increasing sequence with a cache of one. Individual comments remain for the life of the document.
3. For example, Priya opens T1 with ID 101. Another thread gets ID 102. Rahul replies to T1 with ID 103. The smallest ID in T1 remains 101. Gaps are harmless. Concurrent replies can commit in a different order from their assigned IDs.

### Index for thread lookups

**Agreed · decision 039.** Keep the primary key on `id` and add one secondary B-tree on `(thread_id, id)`. For a given thread, the index puts the smallest ID first. This supports the opening-author check and loading the thread's messages in ID order. The leading key also supports filtering by thread alone, so omit a separate index on `thread_id`.

The composite index is wider than an index on the thread alone. Use explicit `ORDER BY id ASC` when order matters. The index can support that order, but the query must request it.

### Comment text

**Agreed · decision 040.** Use `body TEXT NOT NULL` for both opening comments and replies. Require 1–2,000 characters after trimming surrounding whitespace. Reject empty, whitespace-only and oversized input. Preserve internal spaces and line breaks. The assignment leaves the maximum open. We chose 2,000 to give writers a predictable limit.

Show feedback in the composer, validate again on the server and enforce the range with a PostgreSQL CHECK. Use consistent whitespace and character counting rules across all three layers. Test tabs, newlines and multibyte characters explicitly. The limit applies to the message itself. The original selection quote is a separate field.

The [existing HTTP body limit](../backend/README.md#implemented-service) covers the complete request in bytes. Allow room for multibyte text, the quote, anchors and JSON overhead when deciding the comment route limit.

### Reply display order

**Agreed · decision 041.** Show the opening comment first, then replies from oldest to newest. Filter by thread and use `ORDER BY id ASC`, supported by the [composite index](#index-for-thread-lookups). This lets readers follow a question and its answers from top to bottom. Keep the [thread starter check](#identifying-the-opening-comment) independent of which messages are visible.

Assigned IDs determine the display order. Concurrent replies can commit or arrive in a different order. For example, if a client receives reply 103 before 102, it should show 101, 102, 103 once all three messages are present. Reloading the conversation should preserve that order.

### Comment authorship

**Agreed · decision 042.** Every opening comment and reply has `author_id UUID NOT NULL REFERENCES users(id)` in the target schema. The backend assigns the authenticated user’s ID. Client-supplied identity fields cannot select another author.

Join `comments.author_id` to `users.id` to display `users.display_name`. Omit `author_name`. This avoids duplicated names and shows the current account spelling on every message. If renaming becomes available later, older messages will show the new name. The [thread starter check](#thread-starter) compares user IDs.

### Comment timestamps

**Agreed · decision 044.** Use `created_at TIMESTAMPTZ NOT NULL DEFAULT now()` on each opening comment and reply. PostgreSQL supplies the timestamp. Display this time alongside the author. Derive the thread start time from the [opening message](#identifying-the-opening-comment) and omit a separate `comment_threads.created_at` column.

For example, if Priya asks a question at 10:00 and Dinesh replies at 10:15, the thread still started at 10:00. Keep [reply display order](#reply-display-order) and opening-author checks based on the message ID, even when timestamps are equal.

## Sprint 5 discussions

Migration 005 implements comment_threads and comments with binary anchors and cascading document cleanup.

## Sprint 6

Migration 006 adds immutable full-state Yjs checkpoints. The current restoration marker is the newest restoration row ID. Checkpoint insertion and deletion of covered updates share a transaction and document lock.
