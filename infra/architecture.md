# Decision 001 • One service and a durable document store

Use Vue 3 and TypeScript with Vite. A single Node.js 22 Fastify container serves the browser assets and API on the same origin. The first deployment runs privately on Cloud Run in asia-south1. A separate Firestore Native database stores durable application state. The server identity gets data access scoped to this database only. The browser never connects directly to Firestore.

    Vue → HTTPS → Cloud Run / Fastify → Firestore
                ↳ static assets         users, sessions, grants
    Local Docker → same Fastify image → Firestore emulator
    CI → typecheck + tests → container → emulator integration tests
    Release → verified commit → Artifact Registry → private revision → smoke check

One deployable minimizes setup and keeps authentication consistent across HTTP and future WebSocket traffic. Firestore avoids an always-running SQL instance for a small demo. The trade-offs are query constraints, a size limit per record and transaction contention on hot records. Use atomic transactions for session claims. Keep explicit role checks on the server even with a trusted runtime identity.

## Planned collaboration design, not shipped in the first increment

CodeMirror 6 will display a shared Yjs text. WebSockets carry updates. IndexedDB will preserve local changes while disconnected. On reconnect authenticate and verify current document access before applying pending writes. Use Yjs state vectors to exchange missing data. Concurrent edits use stable item identifiers and deterministic ordering. Delivery retries of the same update are safe. Two conflicting human intentions can still require manual cleanup.

Persist binary Yjs state and updates in bounded records. Plain exported text cannot reconstruct shared item identities. Keep version snapshots distinct from live saves. Keep role grants and comments separate from editor-writable text. Expire presence independently of account sessions. Cloud Run can overlap instances during revision changes and times out long connections. Plan for reconnects and cross-instance updates through shared storage before enabling collaboration. An instance limit alone cannot guarantee correctness.

## Rollout

Use a dedicated runtime identity, one CPU, 512 MiB memory, zero minimum instances, low maximum, and no unauthenticated access by default. A deployment can incur costs for active requests, image storage and database operations. Open WebSockets keep a service active. Keep the demo private until its owner decides how reviewers will access it. Retain the last known-good revision for rollback. CI receives no cloud keys.

References: [Cloud Run WebSockets](https://cloud.google.com/run/docs/triggering/websockets), [Firestore limits](https://cloud.google.com/firestore/docs/quotas), [Yjs updates](https://docs.yjs.dev/api/document-updates).
