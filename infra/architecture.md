# Decision 002 • React, Node.js, TypeScript and PostgreSQL

This replaces the preliminary Vue and Firestore proposal. The stack matches the developer's preferences and allows foreign keys and transactions to model documents, membership and share links. Managed PostgreSQL has ongoing instance costs even with no traffic.

    React + Vite → same-origin HTTPS → Express on Cloud Run → Cloud SQL PostgreSQL
    Local Docker → same Express image → PostgreSQL 16 with a named volume
    GitHub Actions → typecheck + tests → Docker Compose → API + browser checks
    Public release → Cloud Build → Artifact Registry → Cloud Run → smoke checks

## Session invariants in the current build

The server runs [forward-only migrations](../docs/database/README.md#migration-timing) before Express starts listening. Each account has a stable UUIDv7. A single conditional INSERT ON CONFLICT statement claims a new, signed-out or expired name. A unique index on `LOWER(TRIM(display_name))` arbitrates concurrent attempts across processes. An active claim returns no row, so the HTTP request gets a 409. The original display spelling is retained.

The opaque random session token lives in an HttpOnly cookie. Only its digest is stored. Sign-out matches that digest so a stale tab cannot release a replacement session. HTTPS cookies are mandatory on Cloud Run. The 12-hour expiry is an application choice. Session identity and per-document presence are separate.

## Infrastructure

Use the Mumbai region, one public Cloud Run demo service with zero minimum instances and a maximum of one, a 60-minute request timeout, and four pooled PostgreSQL connections per process. Cloud SQL is a single-zone shared-core development instance with 10 GB fixed storage. Monitor capacity and costs. Restrict the runtime account to the specific database instance and its password secret. Use a Cloud SQL Unix socket. No cloud credentials are required by GitHub CI.

## Agreed collaboration design

Keep access grants and comment mutations server-authorized. Store binary Yjs updates between full-state historical versions. Use a version as a compaction checkpoint and prune covered updates in the same transaction. Recheck permissions and the last restoration event when reconnecting.

The demo targets one active room host. In-memory presence and live broadcasts do not span overlapping processes. The [infrastructure notes](../docs/infrastructure/README.md) describe this limitation and the last recorded settings. See the [project handbook](../docs/README.md) for implementation notes and decision history.

See [Cloud Run WebSockets](https://cloud.google.com/run/docs/triggering/websockets) and [Yjs updates](https://docs.yjs.dev/api/document-updates).
