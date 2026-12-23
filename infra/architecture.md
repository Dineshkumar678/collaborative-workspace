# Decision 002 • React, Node.js, TypeScript and PostgreSQL

This replaces the preliminary Vue and Firestore proposal. The stack matches the developer's preferences and allows foreign keys and transactions to model documents, membership and share links. Managed PostgreSQL has ongoing instance costs even with no traffic.

    React + Vite → same-origin HTTPS → Fastify on Cloud Run → Cloud SQL PostgreSQL
    Local Docker → same Fastify image → PostgreSQL 16 with a named volume
    GitHub Actions → typecheck + tests → Docker Compose → API + browser checks
    Private release → Cloud Build → Artifact Registry → Cloud Run → smoke checks

## Session invariants

A normalized display name hashes to a stable account ID. A single conditional INSERT ON CONFLICT statement claims a new, signed-out or expired name. The primary key arbitrates concurrent attempts across processes. An active claim returns no row, so the HTTP request gets a 409. The original display spelling is retained.

The opaque random session token lives in an HttpOnly cookie. Only its digest is stored. Sign-out matches that digest so a stale tab cannot release a replacement session. HTTPS cookies are mandatory on Cloud Run. The 12-hour expiry is an application choice. Session identity and later per-document presence are separate.

## Infrastructure

Use the Mumbai region, one private Cloud Run service with zero minimum instances and a maximum of two, and four pooled PostgreSQL connections per process. Cloud SQL is a single-zone shared-core development instance with 10 GB fixed storage. Monitor capacity and costs. Restrict the runtime account to the specific database instance and its password secret. Use a Cloud SQL Unix socket. No cloud credentials are required by GitHub CI.

## Next decisions

Keep access grants and comment mutations server-authorized. Store binary Yjs updates and compacted state separately from historical versions. Account for reconnections and cross-instance messaging before shipping live editing. Avoid relying on in-memory presence across replicas. See [Cloud Run WebSockets](https://cloud.google.com/run/docs/triggering/websockets) and [Yjs updates](https://docs.yjs.dev/api/document-updates).
