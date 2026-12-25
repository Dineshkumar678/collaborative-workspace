# Assignment and acceptance criteria

[Handbook](../README.md) · [Verification plan](../testing/README.md)

The original Sengar Consultancy email requests live collaboration, discussions, role-based sharing, version history and offline synchronization. Evaluation focuses on functionality, code quality and implementation. The screen guide, `Screen_Guide_Collaborative_Workspace.pdf`, describes ten states. Its layout is illustrative. A single editor can cover several states.

## Submission

- Submit source and reproducible setup instructions. The original brief specified two days.
- The follow-up allows a free stack and open-source collaboration libraries, including Yjs or Automerge. The server must enforce roles and persist data.
- A live deployment is a plus. A repository with Docker and clear instructions is sufficient. The [public demo](https://folio-1047559536788.asia-south1.run.app) and [local setup](../../SETUP.md) are available. Reviewers can [browse the source](https://github.com/Dineshkumar678/collaborative-workspace) without signing in.
- The README explains [synchronization, offline changes and conflict handling](../../README.md#sync-offline-edits-and-conflicts). Its [AI disclosure](../../README.md#ai-assistance) names each tool, its use and its contribution. See also the [Docker setup](../../SETUP.md) and [feature checklist](../../README.md#what-to-review).

## Screen guide checklist

The page numbers include the cover. The [reviewer walkthrough](../../TESTING.md) covers the flows below.

| Screen · page | Observable behaviour |
| --- | --- |
| 1 · p. 2 · Sign-in | A display name is sufficient. Reject an active name. A signed-out user returns to the same account and documents. |
| 2 · p. 3 · Documents | Show only owned or joined documents. A new document is private. Use List to see title, owner, last edit, role and online people. Grid adds saved page previews. Include rename and owner-only deletion for everyone. |
| 3 · p. 4 · Live editor | Give each person a distinct colour and named cursor. Show edits within about one second and joins or departures within two seconds. Distinguish Saved, Syncing and Offline. |
| 4 · p. 5 · Discussion | Select text to comment, reply and resolve. Move the anchor with edited text. If the passage disappears, mark the thread orphaned and preserve the original quote. |
| 5 · p. 6 · Personal changes | Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z undo and redo the local author's work. Export current text as Markdown. |
| 6 · p. 7 · History | Snapshot after 30 seconds idle or on demand with a label. Preview read-only. Owners and editors may restore. Record a new version and refresh every open editor. |
| 7 · p. 8 · Share | The owner issues Viewer, Commenter or Editor links. No public listing. Use the highest joined role. Revocation takes effect during an active session. |
| 8 · p. 9 · Join | Preview the granted role. Ask for sign-in only when needed. Joined documents persist across sessions until the last grant disappears or the document is deleted. |
| 9 · p. 10 · Offline | Show a reassuring banner and pending count. Keep local edits and merge with other changes on reconnect. |
| 10 · p. 11 · Viewer | Show a role badge, read-only text, comments, export and history. Hide undo, sharing and restore actions. Reject a direct edit at the server, including HTTP 403 for a forbidden HTTP write. |

## Our choices and the limits of the brief

Owner-only rename, no recycle bin, plain Markdown, a session-only undo stack, independent same-role links and the Sync blocked banner are product decisions. Individual member blocking, rich text, public search, a full per-keystroke audit trail and cross-instance broadcasting are outside the agreed scope.

The history illustration shows version numbers and a named automatic save. Folio shows version numbers, timestamps and labels. Automatic saves have no author. The guide calls for automatic snapshots and a way to restore.

The guide covers a connection dropping during an edit. Sprint 7 also covers reopening previously visited documents without connectivity in the same browser profile. Comment creation and resolution require connectivity.

## Screen guide acceptance checks

Screens 3, 4 and 9 now include participant avatars, a comment button on selection and the offline writing banner. The browser timing check covers the one-second typing and two-second presence targets.
