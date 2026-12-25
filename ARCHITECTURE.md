# How Folio works

[Overview](README.md) · [Setup](SETUP.md) · [Test the design](TESTING.md)

Folio uses one Express 5 service for the React application, HTTP API and WebSockets. PostgreSQL stores accepted changes and access grants. IndexedDB preserves local edits until the server acknowledges them. The running process holds live rooms, cursors and presence.

## Runtime

```mermaid
flowchart LR
  subgraph Browser
    UI["React 19 and CodeMirror 6"] <--> Y["Yjs shared text"]
    Y <--> IDB["IndexedDB"]
    SW["Service worker"] --> UI
  end
  subgraph "Node.js 22 and TypeScript"
    API["Express HTTP API"]
    WS["WebSocket rooms"]
    DB["pg connection pool"]
    API --> DB
    WS --> DB
  end
  UI <-->|"Sessions, documents, links, threads and versions"| API
  UI <-->|"Dashboard presence and changes"| WS
  Y <-->|"Editor updates and acknowledgements"| WS
  DB <--> PG[("PostgreSQL 16")]
```

[server/main.ts](server/main.ts) runs the migrations, attaches the dashboard and editor sockets, resumes pending checkpoints and serves the Vite build. Local Compose and Cloud Run use the same [Dockerfile](Dockerfile).

| Responsibility | Implementation | Design choice |
| --- | --- | --- |
| Session | [accounts.ts](server/accounts.ts), [postgres.ts](server/postgres.ts) | One active claim per normalized display name. PostgreSQL stores the token digest and expiry. The browser receives an HttpOnly cookie |
| Dashboard | [Dashboard.tsx](web/Dashboard.tsx), [documents.ts](server/documents.ts), [dashboardEvents.ts](server/dashboardEvents.ts) | One authorized summary list. The browser filters and paginates ten at a time. `/api/dashboard` signals changes. The client refreshes participants through `GET /api/documents` |
| Page previews | [versions.ts](server/versions.ts) | Grid requests up to ten access-checked previews for its current page. Each reconstructs saved text and returns an excerpt. List view avoids that work |
| Sharing | [sharing.ts](server/sharing.ts), [Sharing.tsx](web/Sharing.tsx) | Independent links grant fixed roles. The server authorizes list, issue and revoke operations for the owner |
| Editor | [Editor.tsx](web/Editor.tsx), [editor.ts](server/editor.ts) | CodeMirror binds to Yjs. Each open document uses `/api/editor/:id` for sync, cursors and role changes |
| Discussions | [discussions.ts](server/discussions.ts), [Discussions.tsx](web/Discussions.tsx) | Two Yjs relative positions anchor a quote. Replies stay with the thread if the selected range disappears |
| Recovery | [offline.ts](web/offline.ts), [vite.config.ts](vite.config.ts) | IndexedDB holds document replicas and pending work. The service worker caches application assets including fonts and the logo |

## From keystroke to durable edit

1. CodeMirror changes the local Yjs text immediately. The browser records the update and pending ID together in IndexedDB.
2. The editor sends a sequenced update over the WebSocket. For this single-instance deployment, the server orders work for each document and checks the current PostgreSQL role before writing.
3. The accepted update and document timestamp persist together. The server acknowledges the sender and distributes the change to peers. Remote updates do not enter another writer’s personal undo history.
4. After a disconnect, the browser reconnects with its session and restore marker. Yjs state vectors describe known client clocks. Missing updates and deletion information let the replicas converge without comparing wall clocks. See [the worked example](docs/sync/README.md).
5. An expired session requires sign-in. Lost write permission or a changed restore marker moves unsynced text and pending IDs into a blocked batch in IndexedDB. The active replica cannot resend that batch. A user who lost read access cannot fetch a new copy.

## Database

The [six SQL migrations](migrations) create eight application tables. The migration runner maintains a separate `schema_migrations` table. Each pending file commits independently before the server starts.

```mermaid
erDiagram
    users ||--o{ documents : owns
    documents ||--o{ share_links : offers
    users ||--o{ document_access : receives
    share_links ||--o{ document_access : grants
    documents ||--o{ document_updates : accumulates
    documents ||--o{ document_versions : retains
    users o|--o{ document_versions : records
    document_versions o|--o{ document_versions : restores
    documents ||--o{ comment_threads : contains
    comment_threads ||--|{ comments : includes
    users ||--o{ comments : writes
```

| Migration | Tables | Key rule |
| --- | --- | --- |
| [001](migrations/001_create_users.sql) | `users` | Unique index on `LOWER(TRIM(display_name))` |
| [002](migrations/002_create_documents.sql) | `documents` | Owner, title and timestamps. Duplicate titles are allowed |
| [003](migrations/003_create_document_grants.sql) | `share_links`, `document_access` | One grant per user and link. Revoking a link cascades to its grants |
| [004](migrations/004_document_updates.sql) | `document_updates` | Incremental binary Yjs updates since the last checkpoint |
| [005](migrations/005_discussions.sql) | `comment_threads`, `comments` | Thread anchors and resolution are separate from timestamped messages |
| [006](migrations/006_document_versions.sql) | `document_versions` | Complete snapshots, optional manual label and optional restore source |

See [database details](docs/database/README.md) for indexes and constraints. Deleting a document permanently removes its dependent links, updates, versions and discussions.

## Version history and compaction

A new document can have text before its first version. After 30 seconds of inactivity with changes, or after 1,000 accepted updates during continuous editing, the server creates a checkpoint. Startup reschedules pending checkpoints after a restart. A manual save requires a label. Checkpoint creation and removal of covered updates happen in one transaction.

A preview leaves the live text untouched. Restore preserves pending committed changes, appends a new version referencing the selected source and resets connected editors. Restoring the same source twice creates two different restoration IDs. The latest ID prevents an older offline replica from silently undoing a restore.

## Access and operating limits

- Each invitation contains a random token in a URL fragment. The server stores its SHA-256 digest and validates the token again on join. Previewing an invitation creates no grant. The highest remaining role wins. See the [role matrix](docs/access/README.md).
- The demo uses a display name for identity. Anyone with a released name can reopen that account. Use disposable sample data. Revocation cannot erase previously downloaded content.
- The public Cloud Run service in Mumbai uses Cloud SQL, a runtime service account and Secret Manager. Its 60-minute request timeout can interrupt sockets. The client reconnects and resynchronizes.
- In-memory fan-out assumes a single active room host. Even with a maximum of one instance, revisions can overlap during deployment. Scaling out would need cross-instance event delivery. The [infrastructure notes](docs/infrastructure/README.md) cover the trade-offs.
- GitHub Actions verifies changes using a disposable Compose stack. A separate release builds a container in Cloud Build, stores it in Artifact Registry and updates Cloud Run by image digest.
