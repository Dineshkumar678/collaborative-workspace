# Backend architecture

The current API exposes owner-only GET/POST /api/documents/:id/links and DELETE /api/documents/:id/links/:link. POST /api/invitations/preview and /join accept a token in JSON. The editor connects at /api/editor/:id and authenticates with the workspace cookie.

[Handbook](../README.md) · [Permissions](../access/README.md) · [Sync](../sync/README.md)

## Implemented service

Node.js 22, TypeScript, Express 5 and `pg` serve the API and built React assets on one origin. [server/main.ts](../../server/main.ts) runs [pending SQL migrations](../../server/migrate.ts) before listening, then starts a pool with up to four connections and a ten-second connection timeout. It serves the Vite build, listens on the configured port and closes the pool on shutdown.

| Route in [server/app.ts](../../server/app.ts) | Contract today |
| --- | --- |
| GET /api/documents | Authenticates the cookie and returns all owned or joined summaries ordered by last edit and ID. An expired session returns 401 |
| POST /api/documents | Accepts an empty request or `{}`. Returns 201 with the new ID and title |
| PATCH /api/documents/:id | Owner only. Accepts a title, trims it and returns the stored ID and title |
| DELETE /api/documents/:id | Owner only. Deletes permanently and returns 204 |
| WS /api/dashboard | Verifies origin and session, then sends ready and documents_changed notifications |
| GET /api/health | Returns an OK flag. This is a liveness check, with no database query |
| GET /api/session | Returns the current display name or null |
| POST /api/session | Accepts a display name. Returns the account spelling and sets a cookie, or 400 for invalid input and 409 for an active claim |
| POST /api/sign-out | Releases the matching session and clears the cookie |

POST, PATCH and DELETE requests require `X-Workspace: 1`. Missing it returns 403. API responses disable caching. The existing 2,048-byte HTTP body limit suits name entry. For [comments and replies](../database/README.md#comment-text), enforce 1–2,000 characters after trimming. The route needs a separate byte budget for multibyte text and the rest of the request. Exact request limits for comments, binary updates and initial sync remain open.

## One name, one session

1. [accounts.ts](../../server/accounts.ts) normalizes Unicode with NFKC, trims and collapses spaces, validates allowed characters and limits names to 48 code points. Case variants share a name key.
2. A conditional insert or update in [postgres.ts](../../server/postgres.ts) claims an account when new, signed out or expired. The database arbitrates simultaneous attempts. The unique name index arbitrates the claim. PostgreSQL returns the stored UUIDv7 and display spelling even when the incoming spelling differs.
3. A random token goes into a 12-hour HttpOnly, SameSite=Lax cookie with the account ID. Only the token digest is stored. Cloud deployment uses Secure cookies. Local Compose explicitly permits HTTP.
4. Verify the digest and expiry on read. Match the digest during sign-out so an old tab cannot release a replacement session. Closing a tab does not release the name.

This exercise permits anyone to claim a signed-out name. Use only demo data. Authentication and online presence have different lifetimes. Old name-digest cookies are ignored. The [UUID account design](../database/README.md#1-users) keeps the same user ID when a user signs in again.

## Target boundaries

| Area | Responsibility |
| --- | --- |
| Document operations | Filter the dashboard by ownership and joined grants. Authorize create, rename, deletion and reads. Verify ownership before document deletion. PostgreSQL [cascades the deletion to threads and messages](../database/README.md#discussion-cleanup). Notify clients after commit. Keep metadata distinct from text |
| Sharing | Generate a token, preview, join and revoke. Derive the effective role from the database |
| Discussions | Use the [generated thread ID](../database/README.md#thread-identifier) for the opener in the same transaction. Check permissions and confirm [thread creation has committed](../database/README.md#identifying-the-opening-comment) before allocating a reply ID. Enforce [resolution permissions](../access/README.md#thread-resolution-permissions) using the current role and, for Commenters, the [opening comment author](../database/README.md#thread-starter). Set [author_id from the authenticated session](../database/README.md#comment-authorship) for every message. Join to users for display names and include the [database-generated posting time](../database/README.md#comment-timestamps) with each message. Return [thread messages in ascending ID order](../database/README.md#reply-display-order). Keep discussions separate from editable text. Omit individual message deletion |
| Versions | Authorize history, preview, manual saves and restoration. Serialize changes with live edits |
| WebSocket room | Track participants, colours, heartbeats, cursor updates and text sync for one document |
| PostgreSQL | Persist identity, permissions, updates, checkpoints and discussions. Rebuild state after process loss |

These are responsibilities within one service. Route names, payloads, module boundaries and WebSocket message formats remain open.

## First dashboard load

**Agreed · decision 047 · screen 2.** The first REST response includes document summaries and a snapshot of who is online in each document. WebSocket carries subsequent presence changes. The list route is implemented. Until editor rooms are introduced, every summary has an empty `onlineUsers` array.

1. Authenticate the session. Query PostgreSQL for the documents the user owns or has joined. Return one row per document with its ID, title, owner, last edit and effective role. Exclude document text.
2. For each authorized document, attach the current participant list from the in-memory room. Count each person once across tabs. Viewing the dashboard does not add the viewer to an editor room.
3. Send the combined result so the dashboard can display names before the socket connects. On subscription and reconnect, recheck access and send fresh presence to cover changes since the HTTP snapshot.

For example, Dinesh sees Priya editing “Q1 Plan” in the first response. If Rahul joins before Dinesh’s subscription is active, the refresh must include both Priya and Rahul. Stop sending presence for documents the user can no longer access.

### Initial list errors

**Agreed · decision 073 · screen 2.** A missing or expired session returns `401` and takes the user back to sign-in. A temporary server failure or network interruption on the first `GET /api/documents` leads to [manual retry](../frontend/README.md#first-dashboard-load-failure). Reserve `200` with `{"documents":[]}` for an authenticated user with no accessible documents.

### Dashboard list size

**Agreed · decision 069 · screen 2.** The implemented `GET /api/documents` returns the signed-in user's complete list in one response. There are no page, limit or cursor parameters. Count each owned or joined document once, even if several links grant access. Return the highest effective role and omit the document body. A signed-in user with no accessible documents gets `200 OK` with `{"documents":[]}`.

With few documents per user, the browser can replace the whole list on refresh. Revisit pagination if the number of summaries or online participants makes responses slow or large.

### Dashboard ordering

**Agreed · decision 070 · screen 2.** Each `GET /api/documents` response lists the most recently updated document first. Order the authorized summaries by `documents.updated_at DESC, documents.id DESC`. When timestamps match, the larger document ID comes first so repeated requests return a consistent order.

The [document timestamp](../database/README.md#2-documents) starts at creation and changes on saved edits, renames and restores by any authorized user. Viewing a document, joining a room, commenting, sharing or taking an automatic snapshot leaves the timestamp unchanged.

For example, Priya edits “Budget Report” after Dinesh edits “Meeting Notes”. Dinesh’s next list request returns “Budget Report” first. Until that refresh, the dashboard keeps “Meeting Notes” in its original position.

### Dashboard stability during editing

**Agreed · decision 071 · screen 2.** Each saved content edit still updates `documents.updated_at` in PostgreSQL. Continue sending edits to the editor room. For ordinary typing, skip dashboard timestamp events, `documents_changed` notifications and list requests.

Keep the last fetched timestamp and row order until the next successful `GET /api/documents`. [Presence updates](#dashboard-presence-updates) still change avatars immediately. [List changes](#dashboard-membership-changes) such as a rename, deletion or change of access and [successful reconnects](#dashboard-reconnect) still trigger the existing refresh flow. A refresh picks up any edits saved since the previous request.

### Last edit timestamp

**Agreed · decision 072 · screen 2.** For each document, `GET /api/documents` returns `documents.updated_at` as an ISO 8601 UTC string in `updatedAt`, for example `2026-12-24T17:30:00.000Z`. Express supplies the instant of the last saved change. [React formats the elapsed time](../frontend/README.md#relative-edit-times) for display.

### Dashboard presence updates

**Agreed · decision 048.** When a participant joins or leaves, send authorized dashboard subscribers the affected document ID and its complete current participant list. The browser replaces that document’s list. Leave other dashboard rows unchanged.

For example, D1 shows Priya and Rahul. Alex joins, so D1’s update contains Priya, Rahul and Alex. If Rahul leaves, the next update contains Priya and Alex. A browser that missed Alex’s arrival can recover from that second update alone. Send an empty list when the last participant leaves. On reconnect, refresh all authorized lists even if no one else joins or leaves.

Count a person once across editor tabs. Publish a join on their first connection and a departure when their last connection closes. Keep dashboard subscriptions separate from editor participation. Stop sending a document’s presence when access is lost.

With small rooms, sending the whole list saves the browser from tracking individual join and leave events. The payload grows with the room size. Text changes still use incremental Yjs updates.

### Dashboard connections

**Agreed · decision 049.** Open one authenticated WebSocket per dashboard tab. Ten document rows in that tab share the same connection. A second dashboard tab has its own connection. Route each [participant list](#dashboard-presence-updates) by document ID. The dashboard observer does not join any editor room.

One heartbeat and one reconnect loop per tab reduce connection overhead. If the socket drops, live presence pauses for that entire tab. On reconnect, recheck access, rebuild the subscriptions and refresh the participant lists. Closing a tab removes only its own subscriptions. This decision covers dashboard presence. Editor connections are a separate concern.

### Dashboard subscriptions

**Agreed · decision 050.** The server chooses which documents send presence updates to each authenticated dashboard tab. On connect and reconnect, reuse the document list’s ownership and joined-link query to determine current access in PostgreSQL. Subscribe the socket once per accessible document, even when several links grant access. Refresh the participant lists. The browser sends no subscription list.

If Dinesh owns D1, joined D2 and has no access to D3, his tab receives updates for D1 and D2. Revoking one D2 link leaves the subscription active if another grant survives. After the last grant disappears, stop D2 updates on all his dashboard tabs. A reconnect must rebuild from current access, including changes made while offline.

This keeps recovery simple for the browser. The initial REST request and WebSocket connection may each require an access query. Dashboard subscriptions never grant write access or make someone an editor-room participant.

### Dashboard membership changes

**Agreed · decision 051.** Use a small WebSocket notification followed by a REST list refresh. This reuses the [first dashboard load](#first-dashboard-load) for infrequent changes to the set of documents or a user's effective role. Each affected dashboard tab makes a list request. The dashboard currently handles creation, rename and deletion. Sharing events will use the same flow.

1. After a change commits, update affected users' server-managed subscriptions. Stop sending presence and content for any document they can no longer access. Continue enforcing current permissions independently of the dashboard refresh.
2. Notify their connected dashboard tabs with a small event such as `{"type":"documents_changed"}`. The notification does not need a document title, ID or content.
3. Each affected tab calls `GET /api/documents` and replaces its list with the authorized result. This covers creation, joining, role changes, losing the last grant, [renaming](#renames-in-other-tabs) and document deletion.

For example, Dinesh joins “Budget Report” in tab 2. Tab 1 receives the notification and shows the newly joined document after the REST refresh. If an Editor grant is later revoked while a Viewer grant remains, the next refresh shows Viewer. Revoking the last grant removes that row.

An existing member opening or leaving an editor changes [presence](#dashboard-presence-updates) only. Keep those updates on WebSocket without a list refetch.

### Dashboard reconnect

**Agreed · decision 052.** After a dropped dashboard connection, authenticate the replacement socket and rebuild [subscriptions](#dashboard-subscriptions) from current access. When the server confirms the subscriptions are ready, the tab calls `GET /api/documents` once and replaces its list with the authorized response. Use the same request as the [initial load](#first-dashboard-load) and [access change refresh](#dashboard-membership-changes).

For example, Dinesh loses Editor access to “Budget Report” while disconnected. If a Viewer grant survives, the refreshed row shows Viewer. If all grants disappear, the row disappears too. This happens even if the tab never receives another change notification.

Failed socket attempts do not trigger list requests. The first connection on page load already has an initial REST request. This extra refresh applies to successful reconnections. Rechecking permissions on the server remains mandatory regardless of what the dashboard shows.

## Dashboard event implementation

[The server](../../server/dashboardEvents.ts) tracks authenticated tabs and their accessible document IDs. Once a write commits, affected tabs receive a small `documents_changed` message. Each tab reads the latest authorized list through REST. An owner check in the SQL WHERE clause protects updates and deletes even when a browser submits another user’s ID. A failed ownership check returns 403. PostgreSQL cascades deletion to links and memberships.

[The browser](../../web/useDashboardEvents.ts) fetches the list on the ready event, with a 1.5 second fallback if opening the socket takes longer. The client reconnects after a dropped socket and reloads the list on readiness. A server heartbeat detects unresponsive tabs. Session expiry closes the connection and returns the tab to sign-in. Editor rooms broadcast cursor, membership and document-specific notifications.

## Creating a document

**Agreed · decision 053 · screen 2.** Selecting **New document** immediately requests a private document. The route is `POST /api/documents`.

1. The browser submits the request without asking for a title.
2. The server uses the authenticated user as owner, generates the document ID and applies the [default title](../database/README.md#2-documents), `Untitled document`. No sharing link or membership is needed for the owner.
3. After the creation transaction commits, return the new document ID and title. The browser opens the details view by ID. The editor will take its place when text editing lands. Notify the owner’s other dashboard tabs using the [list refresh flow](#dashboard-membership-changes).

The owner can rename the document later. Two documents may have the same title. The editor must open the ID returned by the request, even if another untitled document already exists.

### Creation request body

**Decision 074.** For an authenticated `POST /api/documents`, accept an absent body or the empty JSON object `{}`. Return `400 Bad Request` for any JSON field, including `title` or `ownerId`, and for other JSON values such as `null` or `[]`. Validate before inserting the row. Derive the owner from the session and let PostgreSQL supply the default title.

### First version

**Agreed · decision 054 · screens 2 and 6.** Creation inserts only the private document metadata. It adds no rows to `document_updates` or `document_versions`. Opening an untouched document shows a blank editor and empty version history.

Persist each accepted edit immediately. Before the first snapshot, [rebuild from the stored updates](../sync/README.md#snapshots-and-compaction) even when the version list is empty. The first automatic or labelled save starts the history. Creation itself supplies no blank restore target.

### Lost creation response

**Agreed · decision 055.** Disable New document while the request is pending. If the connection drops before the browser receives a result, the server may already have committed the document. Do not automatically retry `POST /api/documents`. Refresh `GET /api/documents` when connected. If the [dashboard reconnect refresh](#dashboard-reconnect) already covers this loss, reuse it.

Show the refreshed list so the owner can check for the document. A title alone cannot identify the result because duplicate titles are valid. This design adds no idempotency key or database field. A manual retry may still create a second document, especially if the first request is still running when the list refreshes.

## Renaming a document

**Agreed · decision 056 · screen 2.** Only the owner may rename a document. The implemented `PATCH /api/documents/{id}` accepts a title. The server checks ownership, validates the [title](../database/README.md#2-documents) and saves it with the updated last edit time in one transaction. Confirm success only after commit.

While the request is pending, keep the last confirmed title in the dashboard row and show “Saving…”. On success, display the returned title. On explicit rejection, keep the previous title and explain the error. A lost response leaves the result uncertain. Refresh the document list and match by ID to recover the saved title.

### Renames in other tabs

**Agreed · decision 057.** After a successful rename commits, send the existing `documents_changed` notification to other authorized dashboard and editor tabs. Each affected tab calls `GET /api/documents` and locates the document by its stable ID. Reuse the [list refresh flow](#dashboard-membership-changes). A rejected or rolled-back rename sends no notification.

If Dinesh renames “Untitled document” to “Budget Report”, Rahul sees the new title and last edit time on the dashboard. Priya sees the new heading in her open editor. Refreshing metadata must preserve her Yjs document, selection, undo history and unsynced edits. Renames are infrequent enough to accept the extra REST request per tab.

## Deletion in an open editor

**Agreed · decision 058 · screens 2 and 3.** After the owner confirms deletion, the server checks ownership and [deletes the document and its dependent rows](../database/README.md#discussion-cleanup). A rejected or rolled-back deletion sends no notification.

After commit, reject further document reads and writes, including late socket edits. Send `document_deleted` with the document ID to connected editor tabs for that document before releasing the room. The event contains no document content. Dashboard tabs continue to use [documents_changed and the REST list refresh](#dashboard-membership-changes).

On receipt, the matching editor stops editing and synchronization immediately and shows “The owner deleted this document.” Preserve any pending local work in a [recovery draft](../sync/README.md#reconnect-decision-tree) before clearing the editor. An unrelated editor stays open. Server enforcement applies even if the event never arrives.

### Missed deletion event

**Agreed · decision 059 · screens 3 and 9.** When reconnecting, authenticate and recheck the document before uploading any pending edits. If the server confirms the document is unavailable and the client missed the deletion event, say “This document is no longer available. It may have been deleted or your access may have changed.” Keep no deletion history solely to distinguish those causes.

Stop synchronization and retain pending edits in a [local recovery draft](../sync/README.md#reconnect-decision-tree) for copying. Never automatically replay them into an unavailable document. If a user still has read access after a downgrade, keep the draft separate from the authorized read-only copy.

Network failures and expired sessions leave access uncertain. Preserve the local work and retry or request sign-in as appropriate. The explicit [live deletion message](#deletion-in-an-open-editor) still applies when the editor receives the event.

## Sharing link roles

**Decision 060 · screen 7.** The owner chooses Viewer, Commenter or Editor when creating a link through the proposed `POST /api/documents/{id}/share-links`. The role stays fixed. Owners can list and revoke links. There is no operation to change an issued link’s role.

Priya and Rahul joined through a Viewer link. Dinesh sends Priya a fresh Editor link. Both remain Viewers until Priya joins through the new link. Then Priya can edit and Rahul remains a Viewer. Revoking the Editor link returns Priya to Viewer while the original grant remains active.

Editing the original link would change permissions for the whole group, including future users of the URL. A separate link avoids that surprise. The [join flow](../access/README.md#issue-preview-and-join) still allows anyone holding the new URL to join.

## A live connection

1. Validate the browser origin, session and requested document. Decide the exact upgrade and error contract during protocol design. A long-lived socket must handle session expiry and sign-out.
2. Join the in-memory room. Track multiple connections per person, assign one colour and announce the first connection. Reconstruct content from durable state. Live memory is disposable.
3. Check the current database role for writes, including edits from previously authorized sockets. Use the [transaction rules](../sync/README.md#snapshots-and-compaction) and acknowledge only committed updates. Never let an editor change ownership or roles through Yjs.
4. Forward cursor and presence changes only to authorized participants. Never persist these as content updates. When a tab closes, remove that connection. Announce departure when the user's last connection is gone.
5. Clean up missed disconnects by heartbeat. The editor server pings connected peers every 500 ms and terminates a peer after 1,400 ms without a pong. A normal socket close updates the room immediately. Test false departures on slow or backgrounded clients. Browser background timers and default awareness expiry alone may miss the target.

## Failure boundaries to decide

Specify how a rollback affects an in-memory Y.Doc, how to invalidate stale sockets when a session changes, how to evict empty rooms and how to coordinate dashboard subscriptions with access changes. Plan for a restart between database commit and broadcast. Reconnection must repair missed messages. One process cannot push a change to sockets in another process without coordination. See [deployment limits](../infrastructure/README.md).

## Sprint 5 discussions

Discussion endpoints under /api/documents/:id/threads use the same document queue as revocation. Creation validates relative positions against committed text and atomically stores the thread and opener. Clients refetch after a committed change.

## Sprint 6

GET /api/documents/:id/versions lists versions newest first. POST creates a labelled checkpoint. GET /:version returns a read-only text preview. POST /:version/restore appends a restoration and refreshes the room. All version IDs are scoped to the requested document.

### Link membership

Owner-only `GET /api/documents/:id/links` returns each active link’s ID, role, creation time and a sorted `members` array of display names. Left joins keep unused links visible with an empty array. The primary key on `document_access` counts each account once per link. Previewing an invitation does not grant access. Revoking one link leaves other grants intact.

### Document card previews

`GET /api/documents/:id/preview` uses the same authenticated access check as version history. It rebuilds the saved Yjs state from the latest snapshot and remaining updates and returns up to 2,400 UTF-16 code units of plain text. The response uses private, no-store caching. No thumbnails or additional document copies are persisted. This trades some server work per visible card for a simpler database. Each dashboard page contains at most ten cards.
