# Folio

[Open the live workspace](https://folio-1047559536788.asia-south1.run.app) · [Local setup](SETUP.md) · [Architecture](ARCHITECTURE.md) · [Testing guide](TESTING.md)

[Technical guide (PDF)](docs/Folio-Technical-Guide.pdf) · [Technical guide (Markdown)](docs/Folio-Technical-Guide.md)

Folio is a collaborative Markdown workspace. Collaborators can edit the same document, discuss a passage, restore an earlier version and keep writing through a network outage.

**Use sample data only.** This demo uses a display name as its only credential. After sign-out or a 12-hour session expiry, anyone who enters the same name can resume that account. Use a unique test name and keep invitation links private.

![Two collaborators discussing a selected passage in Folio](docs/screenshots/editor.png)

## What to review

| Feature | Where to try it | How it works |
| --- | --- | --- |
| Real-time collaboration | Open one document in two profiles. Type and undo in either profile | [Yjs updates and WebSockets](ARCHITECTURE.md#from-keystroke-to-durable-edit) |
| Comments and discussions | Select text, click the comment icon, reply and resolve | [Anchors, quotes and orphaned threads](docs/frontend/README.md#screen-4--comments) |
| Role-based sharing | Create separate View, Comment and Edit links. Revoke one while the guest is connected | [Server-side checks and role precedence](docs/access/README.md#roles) |
| Version history | Save a named version, edit again and preview the earlier text | [Snapshots and restoration](ARCHITECTURE.md#version-history-and-compaction) |
| Offline synchronization | Disconnect one editor, edit in both profiles and reconnect | [Offline merge and recovery walkthrough](TESTING.md#offline-merge-and-recovery) |

## Run locally

### Quick start with Docker Hub

[**Docker Hub setup guide**](docs/docker-hub/README.md) · Start Folio, test collaboration and troubleshoot local setup.

With Docker and Compose v2 running, paste this command in Bash, Zsh or WSL.

```sh
curl -fsSL https://raw.githubusercontent.com/Dineshkumar678/collaborative-workspace/main/compose.hub.yaml | docker compose -f - up -d --wait
```

Open [Folio](http://127.0.0.1:8080). The [Compose file](compose.hub.yaml) starts the [prebuilt Folio image](https://hub.docker.com/r/dineshkumar678/folio-workspace) and PostgreSQL 16, then Folio applies migrations automatically. You can skip Git, Node.js and the local build. To stop the demo and keep the database, run

```sh
curl -fsSL https://raw.githubusercontent.com/Dineshkumar678/collaborative-workspace/main/compose.hub.yaml | docker compose -f - down
```

Run the quick start again to resume with your saved data. See [setup options](SETUP.md#prebuilt-docker-hub-image) for more details.

### Build from source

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

The server checks ownership and reads the highest remaining grant from PostgreSQL. It rechecks the session and write permission for each editor update. Hiding controls in the browser is only a usability aid. Share shows who joined each link. Revoking a link removes its grants. Someone with another valid link keeps the remaining access.

## Persistence and version history

PostgreSQL stores document metadata, sharing grants, discussions and accepted text changes. The server can rebuild a document from the latest full Yjs snapshot and subsequent updates. Automatic snapshots run after 30 seconds of inactivity with pending changes or after 1,000 accepted updates during continuous editing. Editors and owners can also save a named version. Restoring appends a new version, preserving the previous saved state.

## Sync, offline edits and conflicts

- **Live edits.** CodeMirror edits a Yjs shared text. WebSockets carry incremental updates. The server checks access, stores accepted changes in PostgreSQL and acknowledges them. Each writer’s undo history covers their own edits in the current editing session.
- **Offline work.** Open a document online first. A service worker caches the interface and IndexedDB stores the local replica and pending edit IDs. Reopen it in the same browser profile and origin while the session is valid. Text editing and Markdown export work offline. Comments, sharing and versions require a connection. Clearing site data can erase unsynced changes.
- **Reconnect.** The server checks the session, role and latest restore ID. Yjs state vectors identify missing insertions. Updates also carry deletion information, since deleting text alone does not advance an insertion clock. Reapplying the same update leaves the text unchanged. Acknowledgements clear the corresponding pending edits.
- **Conflicts.** If the starting text is `ABCDE`, one person inserts `X` after `A` and another deletes `D` offline, both copies converge to `AXBCE`. Stable item IDs keep the deletion attached to the intended text. Simultaneous insertions both survive in a deterministic order. Writers may still need to edit the resulting wording.
- **Sync blocked.** If a restore, deletion or permission change prevents a safe merge, Folio keeps the full local text on this device without retrying those edits. Use **Copy** or **Download Markdown** in the document banner, or on Your Documents if access is gone. Only a confirmed **Discard** removes that copy from Folio. Clearing browser storage also erases local work.

See the [architecture and database relationships](ARCHITECTURE.md) and [worked synchronization example](docs/sync/README.md).

## Verify

Follow the [two-browser walkthrough and automated checks](TESTING.md). The [CI workflow](.github/workflows/ci.yml) builds the app and tests migrations, session behavior, collaboration, browser flows, offline restarts and screen guide timing. Deployment to the public Cloud Run demo is a separate step.

## AI assistance

| Tool | How it was used | How it helped |
| --- | --- | --- |
| OpenAI ChatGPT | Interpreted the brief, compared architecture choices and worked through concurrent edits, deletion and permission changes | Turned ambiguous cases into concrete examples and expected outcomes for testing |
| OpenAI Codex | Implemented and refined React, Express, SQL migrations, Yjs sync, IndexedDB recovery and deployment tooling. Wrote tests and documentation, ran the application from a fresh clone and checked the live release | Made two-browser tests repeatable, caught mobile layout and setup problems, and verified that blocked edits survive restarts and permission changes |

[Project handbook](docs/README.md) · [Decision history](docs/decisions/README.md) · [Work log](docs/log/README.md)
