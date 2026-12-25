# Folio

[Open the live workspace](https://folio-1047559536788.asia-south1.run.app) · [Local setup](SETUP.md) · [Architecture](ARCHITECTURE.md) · [Testing guide](TESTING.md)

Folio is a collaborative Markdown workspace. Two people can edit the same document, discuss a passage, restore an earlier version and keep writing through a network outage.

**Use sample data only.** This demo uses a display name as its only credential. After sign-out or a 12-hour session expiry, anyone who enters the same name can resume that account. Use a unique test name and keep invitation links private.

![Two collaborators discussing a selected passage in Folio](docs/screenshots/editor.png)

## Run locally

Install Git and Docker with Compose v2. Start Docker, then run these commands. The [public repository](https://github.com/Dineshkumar678/collaborative-workspace) can be cloned without signing in. If you received a source archive, extract it and run the last command from the directory containing `compose.yaml`.

```sh
git clone https://github.com/Dineshkumar678/collaborative-workspace.git
cd collaborative-workspace
docker compose up --build -d --wait
```

Open [Folio on port 8080](http://127.0.0.1:8080). Compose builds the app, starts PostgreSQL 16 and runs all six migrations automatically. No cloud account, host Node.js installation or `.env` file is needed. Stop with `docker compose down`. See [SETUP.md](SETUP.md) for standalone Compose, other ports, a manual PostgreSQL setup and troubleshooting.

## Try it with a collaborator

1. Sign in, choose **+ New document**, click the title to rename it and type a paragraph.
2. Choose **Share → Edit → Create link → Copy**. Open the link in a separate browser profile under a different name. Choose **Open document**.
3. Type together. Each person sees the other’s cursor and avatar. Select text, click the comment icon and post a question. Reply from the other profile.
4. Choose **History** to save a named version. Click a version to preview it. Restoring changes the shared document for everyone.
5. Click the Folio logo to return to **Your documents**. Search by title or switch to List to inspect roles and owners. The three-dot menu lets owners rename or permanently delete a document.

![Your documents with saved text previews, search, presence and layout controls](docs/screenshots/documents.png)

## How permissions work

Each document starts private. The owner can issue separate Viewer, Commenter and Editor links. A Viewer can read, export and inspect history. A Commenter can also discuss passages and resolve their own threads. An Editor can also change text, resolve any thread, save versions and restore. Only the owner manages links, renames or deletes the document.

The server checks PostgreSQL for the highest active grant. Share shows who joined each link. Revoking a link removes its grants. Someone with another valid link keeps the remaining access.

## Sync, offline edits and conflicts

- **Live edits.** CodeMirror edits a Yjs shared text. WebSockets carry incremental updates. The server checks access, stores accepted changes in PostgreSQL and acknowledges them. Each writer’s undo history covers their own edits in the current editing session.
- **Offline work.** Open a document online first. A service worker caches the interface and IndexedDB stores the local replica and pending edit IDs. Reopen it in the same browser profile and origin while the session is valid. Text editing and Markdown export work offline. Comments, sharing and versions require a connection. Clearing site data can erase unsynced changes.
- **Reconnect.** The server checks the session, role and latest restore ID. Yjs state vectors help both replicas exchange missing updates. Receiving the same update twice has no additional effect. Acknowledgements clear the corresponding pending edits.
- **Conflicts.** If the starting text is `ABCDE`, one person inserts `X` after `A` and another deletes `D` offline, both copies converge to `AXBCE`. Stable item IDs keep the deletion attached to the intended text. Simultaneous insertions both survive in a deterministic order. Writers may still need to edit the resulting wording.
- **Recovery.** If editing access is lost or a restore supersedes pending work, Folio isolates the unsynced text in a copyable local recovery draft. It does not automatically overwrite the restored document.

See the [architecture and database relationships](ARCHITECTURE.md) and [worked synchronization example](docs/sync/README.md).

## Verify

Follow the [two-browser walkthrough and automated checks](TESTING.md). The [CI workflow](.github/workflows/ci.yml) builds the app and tests migrations, session behavior, collaboration, browser flows, offline restarts and screen guide timing. Deployment to the public Cloud Run demo is a separate step.

## AI assistance

OpenAI ChatGPT and Codex helped interpret the brief, compare architecture choices and work through examples of concurrent edits and access changes. Codex helped implement the React and Express application, SQL migrations, Yjs synchronization, IndexedDB recovery, interface and deployment tooling. It also helped write documentation and automated tests for duplicate sign-ins, permission changes, restoration and offline merging. Those checks made it possible to repeat the same scenarios locally and in CI.

[Project handbook](docs/README.md) · [Decision history](docs/decisions/README.md) · [Work log](docs/log/README.md)
