# Decision log

[Handbook](../README.md) · [Work log](../log/README.md)

Entries summarize the conclusions of the design discussions. The numbers are references for these notes. The [work log](../log/README.md) separates those conclusions from delivered code.

## Platform and operating model

| ID | Decision | Reason and trade-off |
| --- | --- | --- |
| 001 | Superseded proposal · Vue and Firestore | Relational grants, transaction needs and the preferred stack led to 002 |
| 002 | React, Vite, TypeScript, Node.js, Express and PostgreSQL 16 (framework updated in 068) | One language across the stack and one origin for UI and API. Managed SQL has an ongoing cost |
| 003 | Keep Cloud Run and Cloud SQL, with Docker Compose locally. The demo now has public ingress | Existing infrastructure saves migration time. A self-managed VM adds operational duties |
| 004 | Max one instance, 60-minute timeout, reactive reconnect | Minimize coordination for the demo. Handle lost sockets and acknowledge possible rollout overlap |
| 005 | Work in small increments, with CI and separate release checks | Agree on a feature and understand its trade-offs before implementation. Verify it before proceeding |

See [infrastructure](../infrastructure/README.md) and the [test plan](../testing/README.md).

## Collaboration

| ID | Decision | Reason and trade-off |
| --- | --- | --- |
| 006 | Plain Markdown in CodeMirror 6 | The guide needs collaborative text and Markdown export. Rich formatting would add another content model |
| 007 | Yjs shared text with binary updates encoded as base64 in WebSocket messages | Stable identities and deterministic merging support concurrent offline edits. Meaningful wording conflicts can remain |
| 008 | Per-user, per-document IndexedDB persistence | Offline work survives a disconnect locally. It reaches other devices after sync |
| 009 | Keep cursors and presence in memory | Avoid durable writes for transient events. Heartbeats and explicit disconnect handling are needed |
| 010 | Throttle cursor updates and use relative positions | Deliver regular movement while limiting traffic. Pure debouncing can hide continuous motion |
| 011 | Personal, session-only undo and browser Markdown export | Preserve others' edits and include local unsynced work in downloads. No cross-session undo |
| 012 | Anchored discussions with retained quotes | Preserve the thread after full deletion. Decide the exact replacement and boundary rules before coding |

See [frontend](../frontend/README.md) and the [worked concurrent edit](../sync/README.md#why-use-yjs).

## Identity, documents and permissions

| ID | Decision | Reason and trade-off |
| --- | --- | --- |
| 013 | One active session per normalized display name | Keep session fields on the account. A released display name can be reclaimed by anyone |
| 014 | Target UUIDv7 account IDs and expression-based name uniqueness | Preserve spelling and avoid storing a normalized-name column. The earlier digest-based lookup has been replaced |
| 015 | Private creation, duplicate titles, owner-only rename and confirmed hard deletion | IDs identify documents. No recycle bin. Update last edit in the content transaction |
| 016 | Store only the digest of a random sharing token, show the raw link once | A later copy requires generating another link. Allow multiple independent links per role |
| 017 | One grant per user and link, PostgreSQL enum precedence | Keep the highest surviving role without duplicating role data. Owner is separate |
| 018 | Hard-delete revoked links and cascade to grants only | Remaining grants provide fallback. No individual removal, blocklist or link history |
| 019 | Query PostgreSQL for current permissions on writes | Simpler revocation handling than invalidating a cache. Accept the database round trips |
| 020 | Composite membership key only | Reopening a link is idempotent. Omit joined_at and defer the extra link-only index for this demo |

See [sharing scenarios](../access/README.md) and [database constraints](../database/README.md).

## Durability and versions

| ID | Decision | Reason and trade-off |
| --- | --- | --- |
| 021 | Persist incremental binary edits with BIGINT identity and an index on (document_id, id) | Avoid rewriting the full document on each edit. No individual edit audit |
| 022 | Reuse full-state history snapshots for compaction | Save after 30 seconds idle or on demand. A continuous-edit fallback prevents unlimited pending rows. Its threshold remains open |
| 023 | Save and prune in one coordinated transaction | Rollback retains updates. Omit last_update_id. Every writer needs the same locking rule |
| 024 | Use BIGINT identity for versions, display time and optional label | Avoid per-document counters. Validate scope and authorization regardless of ID predictability |
| 025 | Derive version type from label and restore source | Require a nonblank manual label. Record who manually saved or restored. Automatic saves have no individual actor |
| 026 | Restore by appending a version and preserving the previous head | History remains accessible. Compare the latest restore event ID when reconnecting |
| 027 | Local recovery draft for rejected or stale work | Preserve copyable text without silently replaying edits after revocation or restoration |
| 028 | Use one secondary B-tree on `document_versions (document_id, id DESC)` for history and latest restore lookup | We expect short histories. Scanning a document’s versions for the latest restore is acceptable. Defer a restore-only partial index until measurements justify it |
| 029 | Validate [version field combinations](../database/README.md#valid-version-fields) in the backend and enforce the same three cases with one PostgreSQL CHECK | Give useful feedback and prevent inconsistent rows from other write paths. Keep both layers aligned when the rules change |
| 030 | Use a [simple foreign key for the restore source](../database/README.md#restore-source-document). Check the document and version together in the backend | Keeps the schema simple. A direct database write can still reference another document’s version, so every restore path must enforce the scope |

See [sync and restore](../sync/README.md). If a choice changes, record what replaced it, why and which tests should change.

## Discussions

| ID | Decision | Reason and trade-off |
| --- | --- | --- |
| 031 | Use [separate tables](../database/README.md#discussion-storage) for threads and messages, linked by `comments.thread_id` | Store the quote, anchors and resolution once per discussion. Treat the opening message and replies alike. Reading both together requires a join |
| 032 | Store [selection endpoints](../database/README.md#storing-the-selection) in `start_anchor BYTEA` and `end_anchor BYTEA`. Keep the quote in `original_text TEXT` | Matches the binary format used for Yjs updates and snapshots. Each endpoint is required independently. Inspecting an anchor requires decoding it |
| 033 | Track [thread resolution](../database/README.md#thread-resolution) with `is_resolved BOOLEAN NOT NULL DEFAULT FALSE` | The guide requires open and resolved states. We do not need the time of resolution, so we omit `resolved_at`. Losing the selected text leaves this flag unchanged |
| 034 | Derive [orphaned status](../database/README.md#orphaned-threads) from the current Yjs document and the stored anchors. Omit `is_orphaned` | Avoid synchronizing another flag after edits, merges and restores. Evaluating the status requires document state. Preserve the original quote, messages and resolution flag |
| 035 | [Owners and Editors may resolve any thread. Commenters may resolve only those they started. Viewers cannot resolve threads.](../access/README.md#thread-resolution-permissions) | A Commenter can close their own question once answered. The server must check the current role and, for Commenters, the identity of the thread starter |
| 036 | Derive [thread authorship](../database/README.md#thread-starter) from the opening comment. Omit `comment_threads.created_by` | Avoid duplicating the author. Permission checks must reliably identify the opener even when timestamps tie. A reply must never inherit that role |
| 037 | [Keep the opening comment and all replies](../database/README.md#individual-comment-deletion) until the document is deleted | Resolution closes the discussion and preserves its history and original author. The assignment does not require individual deletion or deleted-message placeholders |
| 038 | Use a BIGINT identity for comment IDs and take the [lowest ID within each thread](../database/README.md#identifying-the-opening-comment) as its opening message | Avoid an extra opening flag and handle tied timestamps. Create the thread and opener atomically and allocate reply IDs only after that transaction commits |
| 039 | Use [one secondary B-tree on comments](../database/README.md#index-for-thread-lookups) with keys `(thread_id, id)` | Supports opening-author lookup and fetching messages in ID order. The extra key takes some space. Omit a separate index on `thread_id` as it is already the leading column |
| 040 | Require [1 to 2,000 characters after trimming](../database/README.md#comment-text) for opening comments and replies | Give users a predictable limit and reject blank or oversized messages in the browser, backend and database. This is a product choice. The guide specifies no length limit |
| 041 | Show the opening comment first, then [replies in ascending comment ID order](../database/README.md#reply-display-order) | Readers can follow the conversation from top to bottom. Assigned IDs give all clients a consistent order when replies arrive out of sequence |
| 042 | Store [comment authorship](../database/README.md#comment-authorship) as a required `author_id` referencing `users.id`. Get the ID from the session and join to `users` for the display name | Avoid copying the same name into each message. Comments show the account’s current spelling. We do not retain a separate historical name |
| 043 | Use a [BIGINT identity for each thread](../database/README.md#thread-identifier) and a required BIGINT foreign key on each message | PostgreSQL allocates the thread ID. Reusing it for the opener and replies keeps references compact. Offline thread creation is outside the agreed scope |
| 044 | Store [comments.created_at](../database/README.md#comment-timestamps) on opening messages and replies. Derive thread creation time from the opener | Readers can see when each message was posted. Keep ID ordering and avoid duplicating the timestamp on the thread |
| 045 | Use [ON DELETE CASCADE on both discussion foreign keys](../database/README.md#discussion-cleanup) from threads to documents and from messages to threads | The server verifies ownership and deletes the document. PostgreSQL handles the dependent rows in the same transaction. Removing highlighted text or resolving a discussion preserves all messages |
| 046 | Use a [single-column B-tree on comment_threads(document_id)](../database/README.md#index-for-document-threads) | We expect few threads per document. Filtering those rows by resolution status is inexpensive at that scale. The index also supports document deletion |

## Dashboard API

| ID | Decision | Reason and trade-off |
| --- | --- | --- |
| 047 | Include [online participants in the first document list response](../backend/README.md#first-dashboard-load). Use WebSocket for live changes | The dashboard can show names immediately. The server combines authorized document metadata with in-memory presence and must refresh it on subscription and reconnect |
| 048 | Send the [complete participant list for the affected document](../backend/README.md#dashboard-presence-updates) when someone joins or leaves | We expect few collaborators per document. Replacing one list keeps the browser logic simple and lets a fresh update correct a missed change. The payload grows with the room size |
| 049 | Use [one WebSocket per dashboard tab](../backend/README.md#dashboard-connections) and route presence updates by document ID | One heartbeat and reconnect loop per tab reduces connection overhead. A disconnect pauses all live presence in that tab until it reconnects |
| 050 | [Server-managed dashboard subscriptions](../backend/README.md#dashboard-subscriptions) cover the authenticated user’s owned and joined documents | Rebuild from current database permissions on connect and reconnect. This can repeat the REST access lookup, but the browser needs no subscription list or resubscription logic |
| 051 | [Notify affected dashboard tabs over WebSocket and refetch the REST list](../backend/README.md#dashboard-membership-changes) when document membership or the effective role changes | Infrequent changes justify a full request per affected tab. This reuses the initial list query and avoids separate client logic for adding, updating and removing rows |
| 052 | [Refetch the document list once after a successful dashboard reconnect](../backend/README.md#dashboard-reconnect) when the server has restored subscriptions | Reuse the same REST request for initial load, access changes and recovery. One extra request per reconnect repairs missed changes even when no further notifications arrive |

## Document creation

| ID | Decision | Reason and trade-off |
| --- | --- | --- |
| 053 | [Create a private document immediately](../backend/README.md#creating-a-document) with the default title `Untitled document`. Open the editor on success and let the owner rename it later | Writers can begin without a title prompt. An accidental click can leave an empty document on the dashboard |
| 054 | [Create only document metadata](../backend/README.md#first-version). Omit an automatic blank version | Untouched documents need no history entry. Before the first snapshot, rebuild from an empty Yjs document and all persisted updates. The original blank page is not a restore target |
| 055 | [Disable New document during creation and refresh the dashboard if the response is lost](../backend/README.md#lost-creation-response) | Avoid repeated submissions while a request is pending. Reuse the REST list without storing idempotency keys. A separate manual retry can still create a duplicate |

## Document renaming

| ID | Decision | Reason and trade-off |
| --- | --- | --- |
| 056 | [Wait for server confirmation](../backend/README.md#renaming-a-document) before replacing the title on the dashboard | Renames are infrequent. Showing a saving indicator avoids a rollback on rejection. If the response is lost, reload the saved title |
| 057 | [Reuse the document change notification and REST refresh after a rename](../backend/README.md#renames-in-other-tabs) | Renames are infrequent. One request per affected tab avoids a dedicated rename handler. Match by document ID and keep the active editor and pending edits intact |

## Document deletion

| ID | Decision | Reason and trade-off |
| --- | --- | --- |
| 058 | [Send document_deleted to connected editors](../backend/README.md#deletion-in-an-open-editor) after commit. Keep documents_changed for dashboard tabs | Editors can stop writing immediately on receipt and explain why. Preserve unsynced work in a local recovery draft. A disconnected client may miss the event |
| 059 | [Use a generic unavailable message on reconnect](../backend/README.md#missed-deletion-event) when access is confirmed lost and the cause is unknown | Hard deletion requires no extra history. Preserve pending text in a copyable local draft and stop sync. Reserve the specific deletion message for a confirmed deletion event |

## Sharing API

| ID | Decision | Reason and trade-off |
| --- | --- | --- |
| 060 | [Keep each link’s role fixed](../backend/README.md#sharing-link-roles). Issue a new link for a different role | A new Editor link leaves everyone on the original Viewer link unaffected. Recipients must join through the new URL. Anyone who obtains it can also join until revocation |

## Sprint 2 · Database migrations

| ID | Decision | Reason and trade-off |
| --- | --- | --- |
| 061 | [Start with a fresh schema](../database/README.md#fresh-schema) and track ordered migrations in Git | Only test accounts exist. Users sign in again. Once a migration has been applied in a shared environment, put later changes in a new file |
| 062 | [Use one transaction per migration](../database/README.md#one-transaction-per-migration), including its history entry. Stop on failure | Earlier commits survive. Retry starts at the failed migration and continues in order. A failed release can leave the database partway through the batch |
| 063 | [Use an existing migration library](../database/README.md#migration-library) | Save development time on file ordering, version tracking and locking. We still write the migrations and verify the transaction and retry behaviour. See decision 064 for the package |
| 064 | [Use node-pg-migrate for schema changes](../database/README.md#migration-library) and keep pg for application queries | It tracks versions, supports locking and can apply each file in its own transaction. See decision 065 for the file format |
| 065 | [Write migrations in raw PostgreSQL](../database/README.md#migration-file-format) using `.sql` files | Direct SQL keeps the schema easy to review and helps us learn PostgreSQL. We give up typed builder helpers and use the forward-only policy in decision 066 |
| 066 | [Use forward-only migrations](../database/README.md#after-a-migration-commits). Keep committed files unchanged and add a new file for each correction | Avoid maintaining and testing down scripts. A failed transaction still rolls back. Corrective SQL alone cannot recover deleted data |
| 067 | [Run migrations before the API starts](../database/README.md#migration-timing) | One startup path for Docker and Cloud Run. Concurrent starters wait for the lock. Schema changes require database privileges at runtime |
| 068 | [Use Express 5](../backend/README.md#implemented-service) for the API and React assets | Dinesh chose Express in place of Fastify. Keep the HTTP contract and test it over a real local connection |

## Sprint 2 · Document dashboard

| ID | Decision | Reason and trade-off |
| --- | --- | --- |
| 069 | [Return all accessible document summaries in one response](../backend/README.md#dashboard-list-size) without server-side pagination. React displays ten documents per page | We expect few documents per user. A single list simplifies loading and refreshing. Response size grows with the number of documents and online participants |
| 070 | [Sort dashboard summaries by most recent update](../backend/README.md#dashboard-ordering) using `updated_at DESC, id DESC` | Reuse the stored timestamp to help people resume recent work. A collaborator’s edit counts too. The document ID breaks ties consistently |
| 071 | [Keep dashboard rows in place during editing](../backend/README.md#dashboard-stability-during-editing) until the next successful list refresh | Prevent rows moving under the pointer and avoid WebSocket events for every edit. The displayed last edit time can lag until refresh. Presence stays live |
| 072 | [Send the last edit time in UTC](../backend/README.md#last-edit-timestamp) and [format it in React](../frontend/README.md#relative-edit-times) | Relative labels can advance without API calls or row movement. The browser still needs a list refresh to learn about later edits |
| 073 | [Offer manual retry when the first document request fails](../frontend/README.md#first-dashboard-load-failure) | Reuse the sign-in screen’s Try again pattern and avoid automatic retry requests. A brief outage may require an extra click. Only a successful empty response shows an empty dashboard |
| 074 | [Accept an empty body or an empty JSON object on document creation](../backend/README.md#creation-request-body). Reject unexpected fields with 400 before inserting | The session supplies the owner and the database supplies the title. A validation error exposes frontend mistakes immediately |
