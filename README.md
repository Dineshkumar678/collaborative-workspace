# Folio • Collaborative workspace

The first feature is display-name sign-in. React and TypeScript run in the browser. Express.js 5 on Node.js serves both the production assets and the session API. PostgreSQL 16 persists names and active sessions.

## Project handbook

Start with the [documentation index](docs/README.md) for the architecture, [decision log](docs/decisions/README.md) and [work log](docs/log/README.md). The [database design](docs/database/README.md) and [collaboration walkthrough](docs/sync/README.md) describe planned features. The current build supports sessions, a live dashboard, role-based sharing and a collaborative Markdown editor.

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

This release starts with empty UUIDv7 accounts. An existing `workspace_users` table stays untouched. Old cookies lead to sign-in again. After sign-in, the dashboard reads owned and joined documents from PostgreSQL. New accounts start with an empty list. On **Your documents**, choose **+ New document** to create a private document. Search by title across all your documents. Results keep the most recently edited documents first and show ten per page. Open a document by selecting its title. Owners can use the row’s **⋯** menu to rename or delete it. The account initial opens Refresh and Sign out. Owners can rename in place from the row menu or by clicking the editor toolbar title. Press Enter to save or Escape to cancel. The toolbar’s **⋯** menu also provides Delete. Rename the document, return to the dashboard and open a second tab to see metadata updates. Only the owner can rename or permanently delete a document. Folio asks for confirmation in a dialog before deleting it.

Choose **Share**, select **View**, **Comment** or **Edit**, then choose **Create link** and **Copy**. The server stores only a token hash. After a reload, create a fresh link to copy and use **Revoke link** to retire an older one.

Open the invitation in another browser profile. Check the owner, title and role, enter a display name if prompted and choose **Open document**. The document appears on the guest’s dashboard. Viewers can read, export, review discussions and preview versions. Editors can type together, see named cursors and matching colored avatars, undo their own changes and export Markdown. Revoking a link removes that grant immediately. A second joined link can still grant access.

### Editor and presence

Choose the **Home** icon to return to your dashboard search and page. Select another document in the sidebar or open ☰ on a phone. **+ New document** stays at the top while you scroll the list. Colored initials match the named cursors. The footer lists everyone online and shows when the document was last saved. Check the save indicator before closing a tab. Use **Comments**, **History** or **Share** to open a panel and Escape to close it. Only owners can share.

### Undo, redo and export

Use **Ctrl+Z** or **Cmd+Z** to undo your last edit in the current editing session. Add **Shift** to redo it. The arrows in the toolbar perform the same actions. Hover over an enabled Undo button or focus it with the keyboard to see the guide’s Before and After example below the document. Escape dismisses it.

**Export** downloads the current text as UTF-8 Markdown, including offline changes. The file excludes comments, cursor labels and the example.

## Verify

Use Node.js 22.16+ and a running Compose stack for the integration checks.

```sh
npm ci
npm run check
docker compose exec -T app node --input-type=module < tests/migrations.mjs
node tests/smoke.mjs
node tests/collaboration.mjs
npx playwright install chromium
npx playwright test tests/browser.spec.ts
node tests/offline.mjs
node tests/guide.mjs
```

The migration test uses a temporary schema in the local Compose database. It intentionally triggers a SQL failure to check rollback and retry. For another port, set BASE_URL to the full localhost URL for HTTP and browser tests. GitHub Actions repeats these checks with a fresh PostgreSQL database on each push and pull request. Deployment is separate and private. See [architecture and rollout](infra/architecture.md).

## Sync, offline edits and conflicts

CodeMirror binds to a Yjs shared text. Each editor sends a state vector when its WebSocket opens. The server rebuilds a room from PostgreSQL when the first person connects, then returns the missing changes and its own vector. Concurrent inserts have stable identifiers, so clients merge them in the same order. Personal undo uses a session-only Yjs undo manager.

The single Cloud Run instance serializes editor messages and link revocation per document. Before accepting an edit it validates the session and looks up the current role in PostgreSQL. It commits the incremental update and document timestamp together, then broadcasts and acknowledges the write. Presence and cursor positions live in memory. The dashboard refreshes on membership and presence changes.

Previously opened documents can be edited offline in the same browser profile. IndexedDB stores each account’s Yjs state, pending update IDs and latest restoration ID. The offline banner appears above the document. New offline text is highlighted during the disconnection. The toolbar shows the pending count after local storage commits. Text and the queue survive a browser restart, while highlighting lasts only for the current editing session. The server acknowledges a write after committing it to PostgreSQL. Acknowledging one browser tab clears only the updates it sent.

**Try the restart flow.** Open a shared document online in two browser profiles. Disconnect the first profile, check the offline banner, type, and wait for a pending-change count. Close that browser. Edit the document from the second profile. Reopen the first profile while still offline and select the previously opened document. Reconnect and wait for **Saved**. Both edits should appear in both editors.

Offline restart uses a cached application shell, the last dashboard list and an unexpired local session hint. The server checks the session, account, current role and restoration ID when the editor reconnects. If write access ended or someone restored a version, the pending text becomes a copyable **Local recovery draft**. A signed-out or expired account must sign in online again. Offline support covers document text. Comments, sharing and history operations require connectivity. Clearing site data also clears any pending local edits.

## AI assistance

OpenAI ChatGPT and Codex assisted with requirement analysis, interview preparation, architecture, migration from the Vue and Firestore prototype, React and Express code, SQL, tests, troubleshooting, cloud setup and documentation. They helped identify simultaneous name claims and stale sign-out as failure cases, and turned those cases into executable checks. Codex helped switch the backend to Express, add startup migrations and test the UUID session transition. Codex implemented the IndexedDB transactions and browser restart tests for offline merges and recovery drafts. Codex helped implement and test anchored comments, snapshot compaction, role checks and stale-replica recovery. Codex implemented the sharing workflow, Yjs synchronization, CodeMirror integration and two-user release tests. Codex also helped implement the dashboard, document routes, WebSocket notifications and tests for permissions, retry behavior and multiple tabs.

## Private deployment check

Authorized maintainers can run the following from an authenticated Google Cloud CLI, then open [the local proxy](http://localhost:8081).

```sh
gcloud run services proxy folio --project=folio-collab-dk-1223 --region=asia-south1 --port=8081
```

In a second terminal run `BASE_URL=http://localhost:8081 node tests/smoke.mjs`. The smoke test creates a throwaway account, exercises the duplicate claim and signs out. The health endpoint is `/api/health`. A direct anonymous request to the service should be denied. The live site requires Cloud Run invocation rights in addition to the demo's own sign-in.

## Sprint 5 discussions

Select text to copy it as usual. Click the floating **Add comment** icon to open the comment form below the paragraph. Type a message and choose **Comment**. The highlighted passage stays visible while you write. The **Comments** count shows unresolved threads. Resolved threads show a green check and strikethrough on messages and replies. On small screens the thread list sits below the editor. Joined readers can follow the conversation. Commenters can reply and resolve their own discussions. Editors and owners can resolve any discussion. Select the quoted text in a thread to jump to the surviving passage. If the passage disappears, the thread is marked **Orphaned** and retains its original quote and messages.

## Sprint 6 version history

Open **History** in the right sidebar. Select a numbered card to preview it in the document area. Choose **Current document** to resume live editing, or **Restore** beside the avatars to confirm a restore for everyone. Manual versions and restores show the recorded author. Automatic snapshots are labelled Auto-save. Owners and editors can save a named version or restore a preview. Restoring keeps the previous head in history and refreshes connected editors. A disconnected writer who missed a restore gets a fresh replica and can copy pending text from the dashboard recovery draft.

After 30 seconds without edits, the running service checkpoints pending updates. Continuous editing triggers a fallback at 1,000 accepted update messages. An instance that stops before its timer fires leaves those updates in PostgreSQL. On startup it schedules unfinished checkpoints again. Compaction saves a complete Yjs document and deletes covered updates in one transaction.
