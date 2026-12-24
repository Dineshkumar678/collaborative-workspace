# Folio • Collaborative workspace

The first feature is display-name sign-in. React and TypeScript run in the browser. Express.js 5 on Node.js serves both the production assets and the session API. PostgreSQL 16 persists names and active sessions.

## Project handbook

Start with the [documentation index](docs/README.md) for the architecture, [decision log](docs/decisions/README.md) and [work log](docs/log/README.md). The [database design](docs/database/README.md) and [collaboration walkthrough](docs/sync/README.md) describe planned features. The current build supports sign-in, sign-out and an authenticated document dashboard.

## Run locally

With Docker and Compose v2 installed, run the following from the repository root.

```sh
docker compose up --build -d --wait
```

Visit [the local workspace](http://127.0.0.1:8080). On machines with the standalone Compose binary use `docker-compose`. Set WORKSPACE_PORT before running Compose if port 8080 is busy. The database is reachable only within the Compose network. Its named volume survives `docker compose down`.

Try signing in as Ravi in one browser and ravi in a separate private window. The second window should report a conflict. Refresh the first window, sign out, and retry in the second. The original spelling should return.

**Use test names and dummy data only.** Per the assignment, a display name is the only credential. Once a session expires or signs out, anyone with the name can take over the account. Closing the browser alone does not free it. Sessions last 12 hours. Local HTTP is enabled only for the Compose demo.

## Database startup

Before Express listens, [node-pg-migrate](server/migrate.ts) applies pending [users](migrations/001_create_users.sql), [documents](migrations/002_create_documents.sql) and [document grants](migrations/003_create_document_grants.sql) migrations in order. Migrations use the connection’s active PostgreSQL schema, which is `folio_app` on Cloud SQL. The database role needs permission to create tables and indexes in that schema. Each SQL file commits with its own entry in `schema_migrations`. A failure blocks startup and preserves earlier commits. After a successful migration, make corrections in a new numbered SQL file.

This release starts with empty UUIDv7 accounts. An existing `workspace_users` table stays untouched. Old cookies lead to sign-in again. After sign-in, the dashboard reads owned and joined documents from PostgreSQL. New accounts start with an empty list. Choose **New document** to create a private document. The details screen shows the owner and title. Rename the document, return to the dashboard and open a second tab to see metadata updates. Only the owner can rename or permanently delete a document. The browser asks for confirmation before deleting it.

The current screen manages document metadata. Editing text, sharing links and displaying live editor presence are upcoming features.

## Verify

Use Node.js 22.16+ and a running Compose stack for the integration checks.

```sh
npm ci
npm run check
docker compose exec -T app node --input-type=module < tests/migrations.mjs
node tests/smoke.mjs
npx playwright install chromium
npx playwright test tests/browser.spec.ts
```

The migration test uses a temporary schema in the local Compose database. It intentionally triggers a SQL failure to check rollback and retry. For another port, set BASE_URL to the full localhost URL before the last two tests. GitHub Actions repeats these checks with a fresh PostgreSQL database on each push and pull request. Deployment is separate and private. See [architecture and rollout](infra/architecture.md).

## Sync, offline edits and conflicts

These are planned for the editor increment. The current release covers sessions, document management and dashboard notifications. CodeMirror 6 will edit a Yjs shared text. WebSockets deliver changes. IndexedDB keeps offline changes local per user and document. On reconnect the server must recheck permissions before exchanging missing updates. Yjs orders concurrent insertions deterministically and tolerates duplicate updates. Collaborators can still disagree about meaning, so the product must preserve version history. A revoked writer's pending edits must never be silently accepted as saved.

## AI assistance

OpenAI ChatGPT and Codex assisted with requirement analysis, interview preparation, architecture, migration from the Vue and Firestore prototype, React and Express code, SQL, tests, troubleshooting, cloud setup and documentation. They helped identify simultaneous name claims and stale sign-out as failure cases, and turned those cases into executable checks. Codex helped switch the backend to Express, add startup migrations and test the UUID session transition. Codex helped implement the dashboard, document routes, WebSocket notifications and tests for permissions, retry behavior and multiple tabs.

## Private deployment check

Authorized maintainers can run the following from an authenticated Google Cloud CLI, then open [the local proxy](http://localhost:8081).

```sh
gcloud run services proxy folio --project=folio-collab-dk-1223 --region=asia-south1 --port=8081
```

In a second terminal run `BASE_URL=http://localhost:8081 node tests/smoke.mjs`. The smoke test creates a throwaway account, exercises the duplicate claim and signs out. The health endpoint is `/api/health`. A direct anonymous request to the service should be denied. The live site requires Cloud Run invocation rights in addition to the demo's own sign-in.
