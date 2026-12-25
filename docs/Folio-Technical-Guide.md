# Folio

Write together, discuss a passage and keep working offline.

### 1. Introduction

- Folio is a collaborative Markdown editor built for the Sengar Consultancy assignment.
- New documents are private. The owner decides who can view, comment or edit.
- Each writer has a local copy. The server checks permissions before saving changes.

### An example

- Dinesh writes a release plan and invites Priya to edit it.
- Priya goes offline and rewrites a paragraph. Dinesh deletes a sentence while she is away.
- When Priya reconnects, Folio merges their edits if she still has permission and nobody has restored an older version.
- If Folio cannot merge her edits, Priya can copy or download her work from the Sync blocked banner.

| Reading guide | What it covers |
| --- | --- |
| 02  Features | What each person can do |
| 03  Quality targets | Speed, reliability and privacy |
| 04  Architecture | How the browser, server and database work together |
| 05  Feature sequences | Step-by-step diagrams for 12 workflows |
| 06  Future scope | Security, scaling and new product features |

### Project links

- [Live workspace](https://folio-1047559536788.asia-south1.run.app)
- [Source code](https://github.com/Dineshkumar678/collaborative-workspace)
- [Docker Hub](https://hub.docker.com/r/dineshkumar678/folio-workspace)
- [Local setup](https://github.com/Dineshkumar678/collaborative-workspace/blob/main/docs/docker-hub/README.md)

## 2. Functional requirements

What people can do in Folio depends on their role in each document.

| Feature | What users can do |
| --- | --- |
| Live editing | Write together and see other people’s edits, names and cursors. |
| Discussions | Comment on selected text, reply and resolve a thread. |
| Sharing | Invite a Viewer, Commenter or Editor. Revoke a link when it is no longer needed. |
| Version history | Save, preview and restore earlier versions. |
| Offline editing | Keep writing offline and sync changes when the connection returns. |

### Who can do what

- The highest active role applies. Only the person who owns the document has owner permissions.

| Action | Viewer | Commenter | Editor | Owner |
| --- | --- | --- | --- | --- |
| Read, export, preview history | Yes | Yes | Yes | Yes |
| Comment or reply | No | Yes | Yes | Yes |
| Resolve discussions | No | Own threads | Any | Any |
| Edit, undo own text, save or restore | No | No | Yes | Yes |
| Rename, delete, manage links | No | No | No | Yes |

### Other actions

- Search your documents or switch between grid and list views.
- Rename a document in place or confirm its permanent deletion.
- Undo your own edits and download the current text as Markdown.

## 3. Non-functional requirements

These requirements cover speed, reliability, access and ease of use.

| Quality | Requirement |
| --- | --- |
| Speed | Show another writer’s edits within 1 second under test conditions. |
| Presence | Show who joined or left within 2 seconds under test conditions. |
| Reliable saves | Confirm an edit only after the database saves it. |
| Consistency | After syncing, everyone should see the same text. |
| Offline recovery | Keep unsynced edits across a browser restart when local storage is available. |
| Access control | Check permissions on the server before accepting changes. |
| Usability | Keep controls easy to use on desktop and mobile. Keep page controls visible while scrolling. |
| Local setup | Start the app and database with one Docker Compose command on Intel, AMD or Apple Silicon. |

### Current operating limits

- Cloud Run is set to one instance. Two versions of the service may briefly overlap during a deployment.
- The instance accepts up to 80 concurrent requests. Each open WebSocket uses one slot, so 80 requests does not mean 80 users.
- Cloud SQL runs in one zone with backups enabled. There is no guaranteed recovery time.

## 4. High-level architecture

The browser handles editing. The server checks access. PostgreSQL saves shared work.

```mermaid
flowchart TB
  A["Local storage · IndexedDB + cached app shell"] <-->|Local replica and assets| B["Browser · React 19 + CodeMirror 6 + Yjs"]
  B <-->|HTTPS and WSS| C["Cloud Run · Express 5 + WebSocket rooms · Node.js 22 + TypeScript"]
  C <-->|Managed database connection| D["Cloud SQL · PostgreSQL 16 · Snapshots, updates and grants"]
```

### In the browser

- React displays the workspace. CodeMirror is the text editor.
- Yjs merges edits. IndexedDB stores local copies, pending edits and blocked changes.
- A service worker saves the app files so a previously opened workspace can load offline.

### On the server

- Express handles sign-in, sharing, comments and version history.
- WebSockets carry edits, cursors and dashboard updates.
- A live room holds each open document in memory. PostgreSQL stores the data needed to rebuild it after a restart.

### Where Folio runs

- The hosted app runs on Cloud Run in Mumbai and uses Cloud SQL.
- Locally, Docker Compose starts Folio and PostgreSQL. Open the app at [127.0.0.1:8080](http://127.0.0.1:8080).

## 4.1 Who can read a document?

The public site encrypts traffic between your browser and Cloud Run. Folio’s server can read the document.

| Where the data travels | Who can read it |
| --- | --- |
| Browser to Cloud Run | HTTPS protects web requests. Secure WebSockets (WSS) protect live edits. A network observer may see timing and size. |
| Inside Cloud Run | Cloud Run ends the encrypted connection. The app can read the content to merge edits and show previews. |
| Server to Cloud SQL | The managed database connection is encrypted. Secret Manager supplies the database password. |
| In PostgreSQL | People with database read access can read comments and titles. They can also rebuild text from the saved Yjs data. |
| On your device | You can read and export the text. Removing access cannot erase copies you already saved. |

### How Folio checks access

- The browser sends a session cookie. The server checks the session and the user’s role before accepting an edit.
- The hosted cookie uses Secure, HttpOnly and SameSite=Lax. The server also checks where editor connections come from.

### What this means for you

- Someone on the same Wi-Fi normally cannot read your encrypted traffic. You can see the document in your own browser because it decrypts that traffic.
- Folio does not use end-to-end encryption. Use sample data because anyone who claims a released display name can reopen that account.

## 5. Feature sequences

## 5.1  Sign-in and session recovery

A display name gives you access to a demo account for up to 12 hours.

```mermaid
sequenceDiagram
    participant A as Browser
    participant B as Session API
    participant C as PostgreSQL
    A->>B: Submit display name
    B->>C: Check and reserve name
    C-->>B: New or released account
    B-->>A: Set cookie and expiry
    A->>B: Reload with session cookie
    B->>C: Check digest and expiry
    C-->>B: Return active account
    B-->>A: Show workspace
```

### Signing in

- Folio cleans up extra spaces and checks that the name is valid.
- PostgreSQL lets only one person claim a name at a time. If it is in use, an error appears below the field.
- The browser gets a session cookie. The database keeps a hash of the token and its expiry time.

### Signing out

- The server ends the matching session and closes its live connections.
- An older browser tab cannot sign out a newer session.
- Once the name is free, anyone can use it to reopen that account.

## 5.2  Dashboard and document lifecycle

Your Documents shows files you own or have joined.

```mermaid
sequenceDiagram
    participant A as Dashboard
    participant B as Folio server
    participant C as PostgreSQL
    A->>B: Request document list
    B->>C: Read owned and joined documents
    C-->>B: Return titles, roles and times
    B-->>A: Include connected participants
    A->>B: Create a private document
    B->>C: Insert owner and default title
    B-->>A: Return ID and open editor
    A->>B: Rename or confirm deletion
    B->>C: Apply owner-only change
    B-->>A: Signal list refresh
```

### Create, search and rename

- New documents start as Untitled document. Different files can have the same title because each has its own ID.
- Search filters the list. Each page shows up to ten documents.
- Press Enter or click outside the title to save. Press Escape to cancel.

### Delete and refresh

- Only the owner can delete a file. Confirming removes its links, discussions and versions. There is no recycle bin.
- Open editors disconnect. Other tabs refresh the list when they receive a change notice or reconnect.

## 5.3  Issue and join a sharing link

The owner chooses a role when creating a link. Guests can check the role before joining.

```mermaid
sequenceDiagram
    participant A as Owner
    participant B as Folio server
    participant C as PostgreSQL
    participant D as Guest
    A->>B: Choose Editor
    B->>C: Store hash and role
    B-->>A: Return token once
    A->>D: Send invitation privately
    D-->>B: Preview token
    B->>C: Look up token digest
    B->>D: Show title, role and owner
    D-->>B: Join with session
    B->>C: Grant access once
    B->>D: Return document ID
```

### Creating a link

- The server creates a random token and stores its SHA-256 hash with the chosen role.
- The guest sees the document title, owner and role before joining.
- Changing the URL cannot turn a Viewer into an Editor. The server reads the role from the database.

### Joining a link

- Opening the same link again does not create duplicate access.
- The owner can see each link’s member count, names and avatars.
- Anyone with the link can sign in and join until the owner revokes it.

## 5.4  Revocation and read-only access

Priya has Viewer and Editor links. If the owner revokes the Editor link, she can still read the document.

```mermaid
sequenceDiagram
    participant A as Owner
    participant B as Folio server
    participant C as PostgreSQL
    participant D as Priya
    A->>B: Revoke Editor link
    B->>C: Delete link and grants
    B->>C: Check remaining roles
    C-->>B: Viewer remains
    B->>D: Send role change
    D-->>B: Attempt text update
    B->>C: Check edit rights
    B->>D: Deny with status 403
```

### When a link is revoked

- The server removes the access granted by that link and checks which other links still apply.
- Priya’s editor switches to read-only mode. She can still view comments, preview versions and export text.
- The server rejects any further edit from Priya, even if she bypasses the interface.

### When no access remains

- The server closes the document connection and removes the file from the dashboard.
- Revoking one link affects everyone who used it. Folio cannot yet remove just one person from that link.

## 5.5  Open a document and edit together

You see your edit immediately. Other writers see it after the server saves it.

```mermaid
sequenceDiagram
    participant A as Writer
    participant B as Editor server
    participant C as PostgreSQL
    participant D as Peer
    A->>B: Send sync request
    B->>C: Check role and restore ID
    B->>C: Load saved text
    B-->>A: Send edits and role
    A->>B: Send numbered edit
    B->>C: Recheck write access
    B->>C: Save edit and time
    C-->>B: Write succeeds
    B->>D: Broadcast accepted update
    B-->>A: Acknowledge sequence
```

### How an edit travels

- CodeMirror updates your text. The browser saves a local copy and sends the Yjs change when connected.
- The server checks your session and role, then saves the change and the new edit time together.
- The server sends the change to other writers and confirms it to you.

### What Saved means

- The browser clears only the pending changes covered by the latest confirmation.
- If confirmation is lost, Folio may send an edit again. Yjs prevents the text from appearing twice.

## 5.6  Presence and remote cursors

Avatars show who is in the document. Colored cursors show where each person is working.

```mermaid
sequenceDiagram
    participant A as Writer
    participant B as Room server
    participant C as Other editor
    A->>B: Join document room
    B->>C: Send participants and colors
    A->>B: Send latest cursor
    B->>C: Forward presence state
    B-->>A: Send heartbeat ping
    A->>B: Return pong
    A->>B: Leave document
    B->>C: Remove departed cursor
```

### How cursors move

- The browser sends the latest cursor position at most once every 75 milliseconds.
- The server shares cursor positions with the room and keeps them in memory. They do not become document history.

### When someone leaves

- Closing the editor removes that connection from the room.
- The server checks each connection every half second. If replies stop for about 1.4 seconds, the next check closes it.
- The dashboard refreshes its list of active people.

## 5.7  Comments, replies and resolution

Select a passage and click the comment icon to start a discussion. Selecting text alone still lets you copy it.

```mermaid
sequenceDiagram
    participant A as Commenter
    participant B as Discussion API
    participant C as PostgreSQL
    A->>B: Send anchors, quote and message
    B->>C: Lock document and check role
    B->>C: Read version and later edits
    C-->>B: Return current state
    B->>C: Save thread and first comment
    B-->>A: Confirm and notify editors
    A->>B: Reply to an open thread
    B->>C: Store author and message
    A->>B: Resolve own thread
    B->>C: Check starter and close thread
```

### How comments stay attached

- Folio saves the start and end of the passage relative to the text, along with the original quote.
- The server checks that the quote still matches. If it changed before you posted, select it again.
- Replies appear in time order with the author and date.

### When text changes or a thread closes

- If part of the passage survives, the comment can stay with it. If the passage disappears, the original quote remains.
- A green indicator and crossed-out text mark a resolved thread. It no longer accepts replies.

## 5.8  Personal undo, redo and export

Undo affects your own edits. Export downloads the text you are viewing.

```mermaid
sequenceDiagram
    participant A as Writer
    participant B as Browser editor
    participant C as Folio server
    A->>B: Type a paragraph
    B->>C: Send local edit
    C-->>B: Receive a collaborator edit
    A->>B: Press Undo
    B->>C: Send inverse local change
    C-->>B: Acknowledge accepted edit
    A->>B: Press Redo
    B->>C: Resend local change
    A->>B: Choose Export
    B-->>A: Download Markdown file
```

### Undo and redo

- Folio groups nearby keystrokes into one undo step. A pause of about one second starts a new group.
- Edits from other people stay out of your undo history. That history ends when you leave the editing session.
- If Priya already deleted the text you added, undoing that insertion may show no visible change.

### Export Markdown

- Export includes unsynced edits when you are offline. During a version preview, it downloads that version instead.
- The browser creates the file. It leaves out comments, sharing links and version details.

## 5.9  Save versions and compact updates

Folio saves small changes as you type. A snapshot combines them into a complete version.

```mermaid
sequenceDiagram
    participant A as Editor
    participant B as Folio server
    participant C as PostgreSQL
    A->>B: Send edits
    B->>C: Store incremental updates
    A->>B: Request named save
    B->>C: Lock document and check role
    B->>C: Read snapshot and updates
    C-->>B: Return persisted state
    B->>C: Insert full Yjs snapshot
    B->>C: Remove included edits
    B->>C: Commit transaction
    B-->>A: Notify history panel
```

### When Folio takes a snapshot

- After 30 seconds without typing, Folio saves any pending changes as a version.
- During continuous editing, Folio also schedules a snapshot at 1,000 updates.
- Owners and Editors can save a named version with a label of 1 to 120 characters.

### How Folio avoids losing changes

- The database saves the full snapshot and removes the changes it covers in one transaction. Both steps succeed or both roll back.
- After a restart, the server looks for changes that still need a snapshot. Older versions remain available.

## 5.10  Preview and restore a version

Preview lets you read an older version. Restore makes it the current document for everyone.

```mermaid
sequenceDiagram
    participant A as Editor
    participant B as Versions API
    participant C as PostgreSQL
    participant D as Other editor
    A->>B: Select version
    B->>C: Read saved version
    B-->>A: Return preview text
    A->>B: Confirm restore
    B->>C: Verify editing role
    B->>C: Save pending changes
    B->>C: Append restored snapshot
    B->>C: Update time and commit
    B->>D: Reset with restore ID
    D-->>B: Reconnect to restored state
```

### What happens during a restore

- The server checks that the selected version belongs to the document and the user can edit it.
- It saves any outstanding server changes, then adds the restored text as a new version.
- Open editors reload the text and clear their undo history. Folio checks where existing comments now belong.

### Why each restore has a new ID

- Restoring version 3 twice creates two separate events.
- A returning browser compares its last restore ID with the server’s ID. This keeps older offline edits from undoing a restore.

## 5.11  Offline edits and reconciliation

Your browser keeps offline edits on this device until it can send them to the server.

```mermaid
sequenceDiagram
    participant A as Editor
    participant B as IndexedDB
    participant C as Folio server
    A->>B: Store edit and pending ID
    B-->>A: Reload replica after restart
    A->>C: Reconnect with state vector and restore ID
    C-->>A: Send missing changes, role and vector
    A->>B: Save merged copy
    A->>C: Send local changes missing on server
    C-->>A: Acknowledge accepted edit
    A->>B: Clear covered pending IDs
```

### How Folio finds missing edits

- Open the document online first. To reopen it offline, use the same browser profile and address while your session is valid.
- Yjs gives inserted text a stable ID using a client ID and a counter. Two clients can use the same counter without a clash.
- A state vector lists the counters each copy knows. The two copies exchange missing edits and deletion information.

### Example

- Start with `ABCDE`. Dinesh inserts `X` after `A`. Priya deletes the original `D` while offline.
- Both copies become `AXBCE`. The letter’s identity stays the same even when its position changes.

## 5.12  When offline work cannot merge

Normal offline edits sync automatically. The Sync blocked banner appears only when Folio cannot safely upload earlier changes.

```mermaid
sequenceDiagram
    participant A as Browser
    participant B as Folio server
    participant C as Local storage
    A->>C: Record edits while disconnected
    A->>B: Reconnect to document
    B-->>A: Report read-only role
    A->>C: Mark pending edits as blocked
    A->>C: Reset local copy
    A->>B: Request authorized state
    B-->>A: Return read-only document
    A->>C: Choose Copy or Download
    C-->>A: Return local text
```

### When sync stops

- If your role changes to Viewer or Commenter, or someone restores an older version, look for **Sync blocked** in the document.
- If the document is deleted or you lose access, find the same actions on Your Documents.
- These changes stay on this device and never upload automatically.

### How to keep your work

- Choose **Copy** or **Download Markdown** to keep the complete local text. Neither action changes the shared file.
- Only confirm **Discard** when you no longer need the unsynced copy.
- Clearing browser storage can erase unsynced changes.

## 6. Future scope

### 6.1 Protect user accounts and documents

- My first priority is to replace display-name sign-in with verified accounts using OpenID Connect. Today, someone who claims a released name can reopen that account’s documents.
- Separate rate limits for sign-in, API requests and WebSocket messages would let me restrict abuse without interrupting normal typing.
- For sensitive documents, I would add optional end-to-end encryption. That would move previews and snapshot creation to authorized devices and require a way to recover lost keys.

### 6.2 Give owners finer control over access

- Today, revoking a shared link affects everyone who used it. I plan to let owners remove one person’s access while keeping the link active for others.
- A Viewer could request editing access directly from the document. The owner could approve it, decline it or grant Commenter access instead.
- Expiring invitations and a history of permission changes would help owners track who has access and why.

### 6.3 Improve writing and review

- I would build on the existing Yjs integration with a rich text editor such as Tiptap. My first additions would be headings, lists, images and tables, with tests for offline editing, comment anchors and Markdown export.
- Version comparisons would show exactly what a restore would change. Suggested edits, mentions and notifications would help reviewers work together.
- Full-text search would help users find a passage even when they forget the title. A recycle bin would let owners recover accidentally deleted documents.

### 6.4 Detect problems before users report them

- I plan to track save failures, API response times, active WebSockets and failed reconnects in Datadog or Google Cloud Monitoring.
- The most useful measure for collaboration is how long it takes a second writer to see an edit. Alerts would flag rising delays without logging document text or access tokens.

### 6.5 Make releases safer

- Folio already runs tests in GitHub Actions. My next step is to deploy each passing build to staging and run two-browser collaboration and offline recovery tests there.
- After approval, the same image would go to Cloud Run. Failed health checks would trigger a rollback to the previous working revision.

## Scaling Folio

### 6.6 Distribute live connections across servers

- Folio currently keeps each editing room in one Cloud Run instance. With multiple instances, two people editing the same document could connect to different servers and stop seeing each other’s changes.
- I would use Redis Pub/Sub to notify every server hosting that document when an edit is saved or access changes. Each server could then update its own WebSocket connections.
- After a missed notification, the server would reload saved changes and recheck permissions. Cursor positions could simply refresh with the next movement.

### 6.7 Scale with demand

- Once rooms can stay in sync across servers, I would raise the Cloud Run instance limit and distribute new connections through load balancing.
- My load tests would cover one busy document and many simultaneous documents. Connection counts, save times and remote editing delays would guide when to add capacity.

### 6.8 Move background work out of the editing process

- I would move notifications, audit events and snapshot creation to background workers. Writers could keep typing while those tasks finish.
- PostgreSQL would still save each edit before Folio confirms it. If bursts of events start delaying background work, I would use Kafka to queue events for workers and replay missed jobs.

### 6.9 Reduce repeated database reads

- The dashboard currently rebuilds saved text to show each preview. Caching frequently opened previews and titles in Redis would reduce that work.
- I would refresh cached entries after edits, renames and restores. The server would still check the user’s current access before returning a preview.

### 6.10 Keep version history manageable

- As documents grow, I would move large snapshots and attachments to Google Cloud Storage while keeping permissions and version details in PostgreSQL.
- Each snapshot would record the last edit it includes. Only after both the upload and the database entry succeed would I remove the edits covered by that snapshot.
- For larger workloads, I would test read replicas and partitioning. Failover and backup recovery drills would show how quickly Folio could resume editing after an outage.
