# Work log and resume point

[Handbook](../README.md) · [Decision log](../decisions/README.md) · [Verification](../testing/README.md)

## Recorded milestones

| Milestone | Evidence and scope |
| --- | --- |
| 23 Dec 2026 · Assignment | Original brief, ten-screen guide and follow-up clarification summarized in [requirements](../requirements/README.md) |
| 23 Dec · `eeb7770` | Initial architecture record. Vue and Firestore were later superseded |
| 23 Dec · `897ee94` | React and Fastify sign-in with PostgreSQL, Compose, tests and CI |
| 23 Dec · `b8f696e` | Application health path and CI browser adjustment. This is the baseline reviewed for the handbook |
| Earlier deployment checks | The project, billing link, private service, SQL instance and scoped runtime permissions were recorded. CI, local checks and private session checks were reported successful. See [infrastructure](../infrastructure/README.md) |
| Subsequent infrastructure decisions | Retained the managed deployment. Reduced Cloud Run maximum to one and raised the timeout to one hour |
| Design discussions | Agreed collaboration, offline, sharing and version principles. Designed five tables. Paused after choosing BIGINT identity for document_versions |
| Documentation pass | Compared the checkout with the discussion and the screen guide. No feature implementation, schema migration, new deployment or live cloud verification |
| Version history · decision 028 | Chose [one secondary index](../database/README.md#history-ordering-and-indexes) for the small expected data volume. Design only. No migration applied |
| Version history · decision 029 | Agreed on [backend validation and one PostgreSQL CHECK](../database/README.md#valid-version-fields) for automatic, manual and restored versions. Recorded proposed tests. No code or schema changes |
| Version history · decision 030 | Completed the sixth table design. Chose a [simple self-reference](../database/README.md#restore-source-document) with a document-scoped source lookup. Added a proposed cross-document rejection test. No migration applied |
| Discussions · decision 031 | Agreed on [one thread with many messages](../database/README.md#discussion-storage). Six table designs complete, two still to detail. Documentation only |
| Discussions · decision 032 | Chose [two BYTEA anchors and a separate original quote](../database/README.md#storing-the-selection). Added a proposed reload test for repeated phrases. No schema changes |
| Discussions · decision 033 | Chose [a boolean resolution flag](../database/README.md#thread-resolution) and added a proposed persistence test. Documentation only |
| Discussions · decision 034 | Chose [dynamic orphan detection](../database/README.md#orphaned-threads). Recorded checks for partial and full deletion after reload. Documentation only |
| Discussions · decision 035 | Agreed on [resolution permissions](../access/README.md#thread-resolution-permissions). Added planned checks for replies, ownership and a downgrade to Viewer. Documentation only |
| Discussions · decision 036 | Chose the [opening comment author](../database/README.md#thread-starter) as the thread starter. Added a proposed check for tied timestamps and later replies. Documentation only |
| Discussions · decision 037 | Omitted [individual comment deletion](../database/README.md#individual-comment-deletion). Added planned checks for retention and document deletion. Documentation only |
| Discussions · decision 038 | Agreed on [BIGINT identity and the lowest ID within a thread](../database/README.md#identifying-the-opening-comment). Added planned checks for rollback, early replies and interleaved IDs. Documentation only |
| Discussions · decision 039 | Selected [the composite comments index](../database/README.md#index-for-thread-lookups) and added a planned lookup test. No migration applied |
| Discussions · decision 040 | Agreed on [comment text validation](../database/README.md#comment-text) across three layers. Added planned boundary and multibyte tests. Documentation only |
| Discussions · decision 041 | Chose [oldest-first replies](../database/README.md#reply-display-order). Updated the test plan for tied timestamps, out-of-order delivery and reloads. Documentation only |
| Discussions · decision 042 | Chose [author ID only](../database/README.md#comment-authorship) for opening comments and replies. Added planned checks for session attribution and name lookup. Documentation only |
| Discussions · decision 043 | Chose [BIGINT for the thread key and matching message reference](../database/README.md#thread-identifier). Added planned checks for separate threads and invalid references. Documentation only |
| Discussions · decision 044 | Agreed on [a posting time for each message](../database/README.md#comment-timestamps). Added a proposed check for persistence and thread start time. Documentation only |
| Discussions · decision 045 | Chose [cascading deletion for threads and messages](../database/README.md#discussion-cleanup). Added planned checks for a second document, unauthorized deletion and rollback. The comments table design is complete. No migration applied |
| Discussions · decision 046 | Chose [a document-only thread index](../database/README.md#index-for-document-threads). This completes the eight planned table designs. Added proposed checks for filtering open threads. No migration applied |
| Dashboard · decision 047 | Agreed on [a combined first response](../backend/README.md#first-dashboard-load) with document summaries and current participants. Added proposed checks for privacy and a join between the HTTP response and WebSocket subscription. Documentation only |
| Dashboard · decision 048 | Chose [full participant lists per changed document](../backend/README.md#dashboard-presence-updates). Added planned checks for missed updates, duplicate delivery, multiple tabs and the last departure. Documentation only |
| Dashboard · decision 049 | Chose [one WebSocket per dashboard tab](../backend/README.md#dashboard-connections). Added a planned check for multiple rows, a second tab and reconnect. Documentation only |
| Dashboard · decision 050 | Chose [server-managed subscriptions](../backend/README.md#dashboard-subscriptions). Added planned tests for multiple grants, live revocation and reconnect with changed access. Documentation only |
| Dashboard · decision 051 | Chose [WebSocket notification and REST refresh](../backend/README.md#dashboard-membership-changes) for access changes. Added a planned test for joining in a second tab, downgrade and revocation. Documentation only |
| Dashboard · decision 052 | Agreed to [refresh the REST list after reconnect](../backend/README.md#dashboard-reconnect). Added a planned test for missed permission changes and failed connection attempts. Documentation only |
| Document creation · decision 053 | Agreed to [create and open a private untitled document](../backend/README.md#creating-a-document) without prompting. Added planned checks for privacy, duplicate titles and owner renaming. Documentation only |
| Document creation · decision 054 | Agreed on [empty initial history](../backend/README.md#first-version). Added planned checks for untouched documents and recovery from persisted edits before the first snapshot. Documentation only |
| Document creation · decision 055 | Agreed on [disabling the button and refreshing after a lost response](../backend/README.md#lost-creation-response). Added planned checks for double-clicks and connection loss before and after commit. No schema or application changes |
| Document renaming · decision 056 | Chose [server-confirmed title changes](../backend/README.md#renaming-a-document). Added planned checks for pending, successful, rejected and lost responses. Documentation only |
| Document renaming · decision 057 | Chose [notification and REST refresh for other tabs](../backend/README.md#renames-in-other-tabs). Added a planned check for a rename during an unsynced edit and a rejected rename. Documentation only |
| Document deletion · decision 058 | Chose [a dedicated deletion event for open editors](../backend/README.md#deletion-in-an-open-editor). Added planned checks for unsynced text, dashboard refresh, late edits and failed deletion. Documentation only |
| Document deletion · decision 059 | Chose [generic messaging after missed deletion](../backend/README.md#missed-deletion-event). Added planned tests for offline deletion, revocation, session expiry and connection failures. No implementation changes |
| Sharing · decision 060 | Chose [fixed roles per link](../backend/README.md#sharing-link-roles). Added a planned test for issuing, previewing, joining and revoking a second link. Reviewed remaining work against the ten guide screens. Documentation only |
| Sprint 2 · decision 061 | Chose a [fresh schema](../database/README.md#fresh-schema) for disposable test users and new migration files for later changes. No data changed |
| Sprint 2 · decision 062 | Agreed on [one transaction per migration](../database/README.md#one-transaction-per-migration). Documented failure and retry checks. No migration code or tests executed |
| Sprint 2 · decision 063 | Chose an [existing migration library](../database/README.md#migration-library) to save development time. Reviewed how the proposed runner would handle the transaction boundary. Documentation only |
| Sprint 2 · decision 064 | Selected [node-pg-migrate](../database/README.md#migration-library). Recorded the transaction settings and compared SQL and TypeScript. No installation or execution |
| Sprint 2 · decision 065 | Chose [raw SQL files](../database/README.md#migration-file-format) for simplicity and direct practice with PostgreSQL. Kept the existing runner and transaction policy. Documentation only |
| Sprint 2 · decision 066 | Chose [forward-only migrations](../database/README.md#after-a-migration-commits). Added a planned check for preserving a saved document during a correction. Documentation only |
| Sprint 2 · decision 067 | [Apply SQL files on startup](../database/README.md#migration-timing) before opening the HTTP port. Implemented migrations 001 and 002 and UUIDv7 sessions. No legacy rows copied or removed |
| Sprint 2 · decision 068 | [Express 5](../backend/README.md#implemented-service) now serves the API and React build. Replaced Fastify injection tests with local HTTP checks and added migration verification to CI |
| Sprint 2 · decision 069 | Chose [one unpaginated document list](../backend/README.md#dashboard-list-size). Added a planned check covering 21 documents, overlapping grants and an empty account. Documentation only |
| Sprint 2 · decision 070 | Chose [most recently updated first](../backend/README.md#dashboard-ordering) with descending ID as the tie-breaker. Added planned checks for tied timestamps and collaborator edits. Documentation only |
| Sprint 2 · decision 071 | Chose [stable dashboard rows during typing](../backend/README.md#dashboard-stability-during-editing). Added a planned check for live presence and a fresh sort after reconnect. Documentation only |
| Sprint 2 · decision 072 | Chose [local relative time formatting](../frontend/README.md#relative-edit-times) using the UTC timestamp from the list response. Added a planned browser clock check. Documentation only |
| Sprint 2 · decision 073 | Chose [manual retry on initial dashboard failure](../frontend/README.md#first-dashboard-load-failure). Added planned checks for temporary failures, duplicate clicks, an empty account and session expiry. Documentation only |
| Dashboard implementation | Added the authenticated list endpoint, grant tables and React list screen. A temporary refresh failure keeps the current rows visible with a warning and Retry as a working assumption. Live presence awaits editor rooms |
| Sprint 2 · decision 074 | Documented the [creation request body](../backend/README.md#creation-request-body) and planned validation checks. Documentation only |

## Dashboard implementation

Implemented the four steps in the [Sprint 2 plan](#sprint-2-implementation-plan). Creation returns 201 with JSON containing the new ID and title. The owner can open the details view, rename a document and confirm deletion. WebSocket messages refresh other authorized dashboard tabs. Editor content and presence belong to the upcoming editor work.

## Progress by evidence

- **Built** · Express 5, automatic startup migrations, UUIDv7 sessions, users and documents tables, React sign-in and return, active-name conflict, sign-out, session persistence, health endpoint, local stack and CI workflow.
- **Designed** · All [eight tables](../database/README.md#target-relationships), personal undo, live presence, cursor throttling, offline merge, recovery drafts, compaction and restore semantics.
- **Partially designed** · Reliable snapshot timing, comment anchor edge cases, API contracts and recovery details.
- **Still to build** · Sharing flows, editor, synchronization, discussions, history, offline experience, export, viewer enforcement and associated tests. Sign-in opens the document list.

### Remaining work

At decision 074, screen 1 has a working session flow. Screen 2 includes document listing, creation, rename and confirmed deletion. The rest of screen 2, screens 3–10 and all five core assignment features still need implementation. Several states share one editor. These are proposed work groups with checks from the [screen checklist](../requirements/README.md).

| Work | Screens | How to verify |
| --- | --- | --- |
| Verify dashboard permissions as sharing lands | 1–2 | Create a private document, sign back in, rename it and delete it. A second user cannot list or open it |
| Add sharing and server permission checks | 7, 8, 10 | Preview and join links. Reject unauthorized writes. Recheck revocation with an open editor once live editing works |
| Connect CodeMirror, Yjs, WebSockets and PostgreSQL | 2, 3, 5 | Verify concurrent edits, reload, presence, cursors, local undo and Markdown export in two browsers |
| Add discussions and history | 4, 6 | Move a comment with its text, reply and resolve. Preview and restore automatic and manual versions in both browsers |
| Handle offline work | 9 | Show pending edits, merge after reconnect and preserve a local draft if access is lost |
| Verify and deliver | All | Run integration checks and CI. Test a clean Docker setup. Document sync, conflicts, offline handling and AI usage. Verify reviewer access if providing a live demo |

## Sprint 2 implementation plan

1. Create a private document. Check the empty request contract, UUID, default title, persistence, privacy and lost responses.
2. Rename a document. Check ownership, title validation, duplicate titles and server confirmation.
3. Delete a document. Require confirmation, check owner permission and verify cascading grant cleanup.
4. Refresh open dashboards when metadata changes. Check another tab, lost connections and access isolation.

After the dashboard, continue through the [feature plan](#remaining-work) one feature at a time. Verify each change locally and record any pending CI and deployment checks.

## Next discussion

**Sharing and roles.** The next feature is issuing a fixed-role sharing link from a private document. Verify the owner check and the one-time return of the raw URL before moving to the join flow.

### Local verification

The dashboard management build passed three session and request tests, eight Chrome scenarios, the API smoke check and the PostgreSQL integration suite in a disposable Compose stack. Tests covered creation with duplicate titles, a lost POST response, another account’s denied rename, cancelling and confirming deletion, grant cleanup and live updates in a second tab. The reconnect scenario simulated a dropped socket. Desktop and 375-pixel mobile layouts were inspected. CI and deployment remain pending.

The dashboard build, session checks, PostgreSQL grant and revocation checks, API smoke test and both Chrome scenarios passed against an isolated local Compose project. The browser failure scenario uses controlled API responses.

The TypeScript build, three automated session checks, Docker image, migration integration checks, API smoke test and two-browser Chrome scenario passed locally. The migration test intentionally fails a SQL statement. PostgreSQL rejects an unlock query in that aborted transaction, then the runner closes the connection and releases the lock. The retry verified that the failed file left no table or history row and the next file waited. Remote CI and GCP deployment have not run for these changes.

## Questions to carry forward

| Area | Still to decide or demonstrate |
| --- | --- |
| Discussion threads | Selection boundaries, orphan detection on replacement and interaction with restore |
| Messages | Request size for multibyte messages |
| History | Manual save permissions, continuous-edit threshold, timer recovery and serialization of restores against in-flight writes |
| Sessions | Expiry while a socket is open, browser storage isolation on shared devices |
| HTTP and WebSocket | Routes, event schemas, origin checks, limits, authenticated joins, retries, durable acknowledgements and pending counts |
| Frontend | Component boundaries, navigation, local draft recovery, error states and exact undo grouping |
| Delivery | Agree on feature order, tests, CI and private demo access. Confirm any revised due date before relying on it |

## Keeping a useful record

For a future entry, capture the date, decision or change, alternative considered, reason, affected guide screen, commit or files, checks and outstanding risks. Record a failed test or pending deployment explicitly. Keep credentials, live share URLs and private correspondence out of the log.

## Sprints 3 and 4 · Sharing and live editing

Added owner-managed links with hash-only storage, invitation previews, idempotent joins and active revocation. Added a CodeMirror/Yjs room, PostgreSQL update log, session undo, presence, cursors and Markdown export. Browser and protocol tests exercise independent users, concurrent edits, persisted reopen and role changes.

## Sprint 5 discussions

Sprint 5 implements and tests anchored threads, chronological replies, role-checked resolution and live refresh.

## Sprint 6

Sprint 6 adds automatic and named versions, read-only previews, atomic compaction, restoration attribution and a fresh editor replica after restore. Owners and editors may save labelled versions. The count fallback uses 1,000 updates.

## Sprint 7 offline editing

Implemented offline text editing across browser restarts. Added transactional per-account, per-document replicas, pending counts, a cached shell and persistent recovery drafts. No server database migration is required.

## Screen guide acceptance checks

Added participant avatars, selection-triggered comment composition and the offline banner. Local two-browser checks measured 13–16 ms for typing, 12 ms for joining, 6 ms for normal departure and 1,466 ms after the last pong. The release suite also checks commenter and viewer controls.

## Screen 1 · Sign-in review

The centered Folio sign-in card follows page 2 of the guide. An active-name error is attached to the display-name input and appears between that field and Continue. Editing the name clears the error.

## Screen 2 · Documents

Matched the page 3 document dashboard, with an account menu and responsive rows. Only owners see Rename and Delete. Other roles can open the document through its title or the row menu.

## Screen 3 · Editor and presence

Updated the editor using page 4 of the screen guide. Added the document sidebar, compact toolbar, named caret labels, online list and relative save time. Browser checks cover long text at seven widths from 320 to 1440 px, navigation, cursor visibility and presence.

## Screen 3 · Typing stability

The badge shows Syncing immediately and returns to Saved after 600 ms without another sync following acknowledgement. The network and local persistence still handle each edit immediately. Only offline edits show a pending count above the document. The toolbar uses larger mirrored undo and redo arrows. Chrome checks measure the toolbar and text position throughout a typing burst.

## Screen 4 · Comments

Matched page 5 with a yellow selection, inline composer, threaded replies, resolve controls and an orphaned state. Kept existing server roles and Yjs anchors. Added browser checks for long quotes, names and messages at six widths from 320 to 1280 px.

## Dashboard and editor navigation

Added inline rename, title search, pagination and an editor Home button. Tested navigation with eleven documents at phone width, including cancelled and saved title edits.

The editor sidebar keeps Documents and + New document above a separately scrolling document list. The same controls stay in place in the mobile drawer.

## Screen 5 · Undo, redo and export

Applied the page 6 behavior to the existing editor toolbar. Preserved the updated arrows, Home button and pinned document creation action. Added a two-browser regression test for interleaved edits, keyboard shortcuts, button states, responsive example layout and the exact contents of an offline Markdown download.

## Screens 6–10 · Remaining screen guide pages

Updated history, link management, invitation sign-in, offline state and viewer access. The invitation preview includes the document owner’s display name. The editor sends an explicit 403 status with a rejected write. Browser coverage includes long titles, version labels and unbroken paragraphs from 320 to 1440 px, guest sign-in, returning guests, revocation, offline edits and read-only controls.

## Local editor refinements

Selecting a passage reveals a comment button while preserving ordinary copying. Resolved threads keep their messages with a green check and strikethrough. History opens beside the editor. A selected version appears in the document area, with Restore before the avatars for writers. Delete and Restore use the same dialog component as Share. Escape cancels the confirmation and leaves the underlying screen open.

- Added owner-only Rename and Delete actions to the editor sidebar and covered desktop and mobile interactions in Chrome.

- Unified the document menus with pencil and trash icons, a divider and distinct hover and keyboard focus states.

- Added per-link member names, counts and colored initials to Share using existing access grants. No database migration was needed.

- Made posting times visible on comments and replies using the existing timestamp returned by the discussion API.

- Previewed a teal, ivory and mint palette with gold dashboard accents, role colors, hover and press feedback, and reduced-motion support using CSS.

- Grouped the inline title field and Save and Cancel icons inside one rounded border. Focus stays visible within the scrollable sidebar.

- Added responsive document cards, saved text previews and a remembered Grid/List switch. Kept the existing last-edited timestamp and owner-only actions.

- Standardized text and controls on self-hosted DM Sans, added the Folio mark and wordmark, and checked the offline asset cache.
