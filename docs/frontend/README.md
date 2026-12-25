# Frontend architecture

The dashboard opens a lazy-loaded CodeMirror 6 editor. Sharing URLs carry the token in the fragment. The invitation screen previews the role before sign-in and requires an explicit join. The editor binds Markdown text and local undo to Yjs and throttles cursor messages to 75 ms.

[Handbook](../README.md) · [Ten screen states](../requirements/README.md) · [Sync and recovery](../sync/README.md)

## What runs today

[web/main.tsx](../../web/main.tsx) renders one React 19 and TypeScript workspace component with [CSS](../../web/style.css). Vite builds the browser bundle. It loads the session at startup and on focus, prevents duplicate form submits and shows busy, retry and sign-in error states. A successful login opens the dashboard. A failed background refresh retains the current account’s list with a warning and Try again. A 401 returns to sign-in. The browser refreshes on an online event after an initial successful load. Each open dashboard subscribes to metadata changes through a WebSocket. The server owns the session cookie.

## Planned experience

The following are user flows. Component boundaries, routing and visual design remain open.

| Surface | Behaviour |
| --- | --- |
| Dashboard | Show [all owned and joined documents](../backend/README.md#dashboard-list-size) once each without pagination controls. Display the [most recently updated documents first](../backend/README.md#dashboard-ordering), preserving the server’s tie-breaking order. Show an empty state when the list is empty. Show effective role, owner, last edit and online participants from the [first REST response](../backend/README.md#first-dashboard-load). Share [one WebSocket per dashboard tab](../backend/README.md#dashboard-connections) across all rows. Each [presence update](../backend/README.md#dashboard-presence-updates) replaces only the matching document’s participant list. An empty list clears its avatars. On reconnect, let the [server rebuild subscriptions](../backend/README.md#dashboard-subscriptions) and refresh participant lists. The browser sends no document IDs to subscribe. Allow private creation, owner rename and confirmed owner deletion. Duplicate titles are valid |
| Link entry | Preview the link role. Keep the intended destination through sign-in. Join once and open the document. Handle a revoked link without opening stale content |
| Editor | CodeMirror 6 editing plain Markdown, named cursors, matching avatar colours, connection status, role badge and permitted actions |
| Discussion panel | Open the composer on selection. Show [message length feedback](../database/README.md#comment-text) for comments and replies before submission. Show the [author’s display name](../database/README.md#comment-authorship) and [posting time](../database/README.md#comment-timestamps) for each message. Show quoted text, resolved state and orphaned status. Follow the opening message with [oldest-first replies](../database/README.md#reply-display-order). Place late arrivals in ID order. Show Resolve on open threads according to [current permissions](../access/README.md#thread-resolution-permissions). Refresh controls when the role changes. Omit individual comment deletion controls |
| History | Show “No versions yet” until the [first snapshot](../backend/README.md#first-version). Keep the editor content and save status independent of this empty state. Preview a version read-only without replacing the active document. Offer a labelled save when authorized and restore for Editor or Owner |
| Sharing | Owner selects Viewer, Commenter or Editor when creating a link. Show the URL for copying once. List each existing link with its fixed role and a Revoke action. Offer a new link for a different role |
| Viewer | Keep text read-only. Allow reading comments, export and history. Hide mutating controls. Server enforcement still applies |

### New document

[Create a private document](../backend/README.md#creating-a-document) as soon as the user selects **New document**. Send an empty request body and the usual workspace header. The endpoint also accepts an empty JSON object. See the [creation request contract](../backend/README.md#creation-request-body). Skip the title prompt. On success, open the details view by the returned ID with the default title `Untitled document`. The planned editor will receive focus on creation. Let the owner rename it later.

Disable New document and guard against repeated submissions until the request finishes. If the [creation response is lost](../backend/README.md#lost-creation-response), tell the user the outcome is uncertain. Refresh the dashboard when connected and let the user check the list. Never automatically resubmit or select a document by title.

### Renaming a document

Show the rename action only to the owner. Keep the draft title in the input and the last saved title in the dashboard row. Show “Saving…” while waiting for [server confirmation](../backend/README.md#renaming-a-document). On success, use the returned title. On rejection, keep the saved title and show the error. If the response is lost, refresh the list before reporting the result.

When [another tab renames a document](../backend/README.md#renames-in-other-tabs), reuse the list refresh and update the matching row and editor heading by ID. Keep the editor mounted so that local edits, cursor position and undo history survive.

### Deletion while editing

Handle [document_deleted](../backend/README.md#deletion-in-an-open-editor) only for the matching document ID. Stop editing and synchronization on receipt and tell the user the owner deleted the document. If text is pending, preserve it in a separate local recovery draft and offer a way to copy it. Keep the draft accessible when leaving the editor. Dashboard tabs refresh their document lists as usual.

If the tab [missed the deletion event](../backend/README.md#missed-deletion-event), wait for a definitive access check before showing the generic unavailable message. When a local recovery draft exists, offer **Copy changes** and **Back to dashboard**. A failed network request or expired session calls for retry or sign-in instead.

### Relative edit times

**Agreed · decision 072.** Keep the [UTC timestamp](../backend/README.md#last-edit-timestamp) from the most recent successful list response. React compares it with the browser clock to display a relative label. At 10:00 PM, an edit saved at 9:58 PM reads “2 minutes ago”. At 10:10 PM, the same timestamp reads “12 minutes ago”. The label can change without a network request, a change to the stored timestamp or a change in row order.

A single timer shared by all visible rows could update labels once a minute. A [list refresh](#dashboard-list-refresh) supplies newer edit timestamps.

### First dashboard load failure

**Agreed · decision 073.** If the first document list request fails because the network or server is unavailable, show “Couldn’t load your documents” and **Try again** immediately. Reuse the [sign-in flow](../../web/main.tsx) error message and pending request pattern. A click repeats `GET /api/documents` once. Ignore repeated clicks while that request is pending. Do not schedule a retry timer.

Only show the empty dashboard after a successful response with no documents. For [an expired session](../backend/README.md#initial-list-errors), return to sign-in. This decision covers the first load. The existing WebSocket reconnect flow remains separate.

### Dashboard list refresh

[Keep rows stable during typing](../backend/README.md#dashboard-stability-during-editing). Preserve the fetched last edit timestamp and row order until a new list response succeeds. Live avatar changes leave the order intact.

Reuse the initial document list request on a [document access change notification](../backend/README.md#dashboard-membership-changes) and once after the server restores subscriptions on a [successful reconnect](../backend/README.md#dashboard-reconnect). Replace the rows with the authorized response. A lower role updates the badge and available actions. A lost grant removes the row if no access remains. A participant entering or leaving the editor only changes the avatars on that row.

## State ownership

- **React** manages the session view, document list, dialogs, role, banners and counts. Preserve editor instances across ordinary UI updates.
- **CodeMirror 6 and Yjs** manage collaborative text and selection. The planned binding is `y-codemirror.next`. Avoid two independent copies of editable text competing for authority.
- **IndexedDB** preserves offline work per account and document. We discussed `y-indexeddb`. Keep stale replicas and pending recovery drafts separate when changing accounts or restoring history.
- **Awareness and the live room** carry current participants and cursor positions. A colour belongs to a person in the current document. It is assigned dynamically and need not persist in users.

These editor libraries are planned additions. See [package.json](../../package.json) for installed dependencies.

## Important interactions

### Comments follow the selected text

In `ABCDE`, Priya comments on `CD`. Inserting X before C should move the highlight with CD. Deleting C alone leaves D highlighted. Deleting the whole passage keeps the discussion and original quote marked orphaned. A full replacement should avoid silently attaching the old discussion to unrelated text.

Once the document has loaded, [derive orphaned status](../database/README.md#orphaned-threads) from its current state and both [stored Yjs anchors](../database/README.md#storing-the-selection). Reevaluate on relevant edits, sync and restore. Display the saved original quote if the passage disappears. Keep the orphaned indicator independent of the [resolution flag](../database/README.md#thread-resolution). Fixed offsets drift. Relative endpoints alone do not prove original characters survived a replacement. Decide boundary association, orphan detection and behaviour after restoration when designing the thread table.

### Undo, redo and export

Use a local Y.UndoManager scoped to this shared text and configured for local edit origins. Bind Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z. Avoid a second independent editor history. Group nearby typing into undo units. A pause of one or two seconds was discussed, with the exact capture interval still open. Undo belongs to the current editing session only.

If Dinesh types a line, Priya adds hers and Dinesh adds another, his undo removes only his latest group. A deletion already made by a collaborator should not cause unrelated text to disappear.

Create a Markdown download in the browser from the current local text using a Blob. This works for viewers and can include offline edits before synchronization. The download is a text export and cannot rebuild Yjs identities or version history.

### Presence and feedback

Throttle outgoing cursor changes to about 50–100 ms, sending the latest position and a final update when movement stops. A debounce alone can hide continuous movement. Use relative positions so remote inserts do not displace the cursor from its intended text.

| State | What the user should understand |
| --- | --- |
| Offline · N pending | Changes remain on this browser. Keep typing if editing was allowed |
| Syncing | Local work is awaiting server confirmation or missing updates are being exchanged |
| Saved | Server acknowledgement covers the pending work |
| Recovery draft | Access or the underlying version changed. Preserve a separate copy for manual recovery |

Distinguish local persistence failures from ordinary offline editing. Do not reassure the user that a write is safe if browser storage failed. Copy and retry behaviour for storage errors is still open.

## Sprint 7 offline editing

The service worker caches the release shell and its JavaScript and CSS. REST and WebSocket traffic goes to the server. After an offline restart the dashboard uses the last list for the unexpired cached account. The editor loads its IndexedDB replica before opening a socket.

## Screen guide acceptance checks

The editor and dashboard show participant initials with names in the same color as each person’s cursor. Multiple tabs for an account share its color. Selecting text leaves copying available. Commenters, editors and owners can click the floating comment button to open the composer. The offline banner reassures writers when local recovery storage is available.

## Screen 2 · Documents

The dashboard uses the five columns from page 3 and an actions menu per row. On screens up to 760 pixels wide, each document stacks its labeled details. Titles and names can wrap, as can groups of online avatars. The account menu contains Refresh and Sign out.

## Screen 3 · Editor and presence

Dashboard supplies the document list, title actions and recovery feedback. Switching documents mounts a fresh Editor keyed by document ID. The toolbar and footer use the same participant list. Save time starts from document metadata and advances on server acknowledgements or remote edits. The Comments count comes from the discussion list.

The sidebar becomes a drawer at 800 px and below. Long titles shorten in navigation and wrap in the page heading. CodeMirror wraps long lines. Remote name labels move left near the edge of the writing area. Comments, history and sharing use one panel at a time.

## Screen 4 · Comments

A CodeMirror mark highlights the selection. A block widget after the selected paragraph hosts the React comment form without inserting its contents into Yjs. Mouse selection finishes before opening the sidebar so the line wrapping stays stable during a drag. The thread list stacks below the editor at 800 px and narrower. Each panel scrolls independently.

The quoted passage links back to its current Yjs range. Orphaned threads show the deleted quote and retain their reply and resolve actions. Resolved threads remain readable and leave the open count.

## Finding and renaming documents

Dashboard filters the existing list by case-insensitive title before slicing it into pages of ten. A search starts at page one. When access or deletion changes the page count, navigation stays within the remaining pages. Home returns to the dashboard with the existing search and page. The editor sidebar still offers every accessible document.

Owners can choose Rename from the row menu or click the editor toolbar title. The same inline input replaces the title in either location. Enter submits the existing PATCH request and Escape cancels it.

## Screen 5 · Undo, redo and export

Only the local CodeMirror binding registers its origin with the Yjs undo manager. A remote text edit ends the current typing group, so the next local edit can be undone independently. Toolbar actions return focus to the editor. The Before and After illustration lives outside CodeMirror. It stacks vertically when the writing area is narrow.

Export reads the live Yjs text and produces a Markdown file locally. The filename replaces unsupported characters, keeps one .md extension and limits the base to 240 UTF-8 bytes.

## Screens 6–10

- **Version history** opens in the right sidebar, with the live document visible until a version is selected. Version numbers follow the document’s chronological history. The selected snapshot stays in view as new saves arrive. On narrow screens the list sits below the preview. A read-only preview leaves the connected editor mounted and hides its editing controls. Restore appears before the avatars for owners and editors.
- **Sharing** opens a modal with View, Comment and Edit. A token is available to copy only while the issuing editor retains it. Link management uses the link ID. Changing the role selector leaves existing grants unchanged.
- **Invitations** show the owner, title and role. Open document signs in if needed, joins once and removes the token from the address bar after success.
- **Offline editing** shows the durable queue count and highlights new local insertions with temporary CodeMirror decorations. Highlights never enter the saved text. Sync and acknowledgement still use Yjs and IndexedDB.
- **Viewers** get a read-only editor, role badge and access banner. They can preview history and export text. An actual rejected write produces a 403 notice.

Owners can use the three-dot menu beside each document in the editor sidebar to rename it in place or confirm deletion. Managing a different document keeps the current editor open.

### People who joined each link

Share shows the owner the number of people who joined each active link, their names and colored initials. Colors are assigned within the modal and do not indicate online status. Reopening Share or creating another link refreshes membership. An unused link shows “No one has joined yet”.

Each comment and reply shows the server-recorded posting date and time in the reader’s local time zone, including in resolved discussions.

### Colors and interaction feedback

The shared palette in `web/style.css` uses deep teal for primary actions, mint for selection, ivory for reading surfaces and gold for the dashboard's New document button. Role labels remain visible alongside their colors. The editor keeps distinct participant colors for live cursors and avatars.

Buttons, popovers and panels use short CSS transitions and entrance animations. They leave layout dimensions unchanged. Reduced motion disables these effects. The save indicator and document text stay still while typing.

### Your documents layouts

Grid is the default. The layout control beside search switches to List for owner, role and full editing details. The browser remembers this preference. Both views use the same search, pagination, online avatars, document actions and last-edited order.

Cards show a scaled plain-text excerpt of the saved document, with an empty sheet for a blank document. Click the sheet or title to open it. The date is the last edit, since Folio does not track individual open times. Previews are requested only in grid mode for the displayed page. They retry on reconnect and do not include unsynced offline drafts.

### Typography and logo

Folio bundles DM Sans Variable via Fontsource. The shared CSS font stack falls back to system fonts for unsupported characters. The [SIL Open Font License](../../web/public/dm-sans-license.txt) ships with the app. The [Folio mark](../../web/folio.svg) combines a page and a conversation bubble. The sign-in and invitation screens and the dashboard use the shared Brand component. In the editor the mark opens Home. The browser tab uses the same SVG. The offline shell includes the SVG and both font files.
