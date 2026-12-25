# How edits survive disconnects and restores

[Handbook](../README.md) · [Database](../database/README.md) · [Server responsibilities](../backend/README.md)

The current editor uses Yjs state vectors, PostgreSQL checkpoints and a restore marker. IndexedDB stores each local replica across browser restarts.

## Why use Yjs?

Dinesh and Priya start with `ABCDE`. Dinesh inserts X after A. Priya deletes D while offline. Their local texts are `AXBCDE` and `ABCE`. Replacing the whole document with whichever copy arrives last discards one intention. Replaying a zero-based deletion at index 3 after the insertion would delete C. The expected result is **AXBCE**.

Yjs uses a sequence CRDT. Inserted content has stable identities based on a Yjs client ID and logical clock. Positions can move while identities stay stable. The deletion still targets the original D. A client ID belongs to a Yjs editing instance and is separate from a user's database ID. The clock tracks inserted data, independently of wall time. Two clients can both use clock 6 because their client IDs differ. No server renumbering is needed.

With operational transformation, the system would transform concurrent operations against each other. We chose Yjs for offline edits, deterministic merging and existing bindings. We do not implement our own transformation engine. Two inserts at the same location both survive in a consistent order. The result may still need a person to revise the wording.

## A worked state-vector exchange

A state vector maps each client to the next contiguous clock the receiver expects from it. It is neither a visible character count nor a complete change history. For simplicity the example uses only ASCII and illustrative client IDs.

| Step | Dinesh, client 101 | Priya, client 102 |
| --- | --- | --- |
| Shared start | `ABCDE`, `{101: 5}` | `ABCDE`, `{101: 5}` |
| Work offline | Insert X after A → `AXBCDE`, `{101: 6}` | Delete D, append Y → `ABCEY`, `{101: 5, 102: 1}` |
| Exchange missing state | Receive Y and the deletion of D | Receive X |
| Converged | `AXBCEY`, `{101: 6, 102: 1}` | `AXBCEY`, `{101: 6, 102: 1}` |

X has identity (101, 5), Y has (102, 0). D was (101, 3). A deletion alone does not advance an insertion clock. Yjs sends deletion information in its updates. **Equal state vectors alone cannot prove that both replicas applied every deletion.** Use the Yjs sync mechanism. Do not skip exchanging deletion information based on vector equality.

Reapplying the same update has no additional effect on the document. This is idempotency, and the server can still acknowledge a retry. It does not automatically deduplicate database records, pending counters or notifications.

## From a keystroke to Saved

1. CodeMirror edits a shared Y.Text. Apply edits optimistically and persist local state in IndexedDB under the account and document. Hold an explicit notion of pending local changes.
2. Send incremental Yjs updates encoded in base64 over the editor socket. The server checks the restoration marker at handshake. For each text update it verifies the session, checks the current role and decodes the update before persistence.
3. Persist accepted bytes and touch documents.updated_at in the same transaction. Broadcast committed changes and acknowledge the origin. A failed transaction must not leak a change through a cached live document.
4. Indicate Saved only when pending local work is durably acknowledged. Applying a remote update must not enqueue it as a new local edit.

Each local update gets a random ID. A single IndexedDB transaction merges its bytes and appends its ID to the pending set. A socket sequence number identifies a transmission. Its acknowledgement removes only the IDs covered by that transmission. A dropped acknowledgement must not inflate the count indefinitely. An offline change is visible only in that browser until synchronized. A second device cannot retrieve it from the server yet.

## Reconnect decision tree

Reopen the socket after timeouts, connection loss or instance restarts. The editor schedules a retry after one second on a retryable disconnect. Restore the session and check the document before exchanging content.

| Current state | Action |
| --- | --- |
| Session expired | Pause sync, preserve pending work and require the correct user to return |
| Document deleted or access lost | Stop syncing after [close code 4003](../backend/README.md#deletion-in-an-open-editor). Mark pending changes as blocked and offer copy or download. An offline browser [rechecks access](../backend/README.md#missed-deletion-event) on reconnect |
| Now Viewer or Commenter | Block pending edits. Open a clean read-only text replica if still permitted |
| Latest restore ID changed | Block unsent edits from the previous version. Load the restored head. Never automatically replay stale edits |
| Still allowed, same restore ID | Exchange missing Yjs state both ways, persist and acknowledge. Return to Saved when pending work clears |

With no previous restore, compare against an empty marker. Keep the last known restoration ID with local state across reloads. An IndexedDB transaction saves blocked text and pending IDs before replacing the active replica. The existing drafts store keeps older copies accessible. Blocked changes never enter the automatic sync queue again, even after access returns. Confirming Discard removes only the chosen batch. An offline user may copy changes back manually after regaining access. Revocation cannot erase information already downloaded.

## Snapshots and compaction

**Before the first snapshot** · A [new document](../backend/README.md#first-version) has no saved versions. Start with an empty Y.Doc and apply every committed update for that document. With zero updates the editor is blank. With updates it can already contain text, even while the history panel is empty. After the first snapshot, start with the latest checkpoint and apply the remaining updates.

An incremental update covers changes. A full-state checkpoint can populate an empty Y.Doc by itself. Use a full Yjs state update such as `Y.encodeStateAsUpdate(doc)` for the latter. Plain Markdown loses identities. The lightweight `Y.snapshot` metadata alone is insufficient for an independent historical copy.

- Every accepted edit is durable immediately. The 30-second timer concerns history and cleanup. After **30 seconds of document-wide inactivity** with new changes, save a version. A labelled save can also compact.
- Continuous typing needs a count-based fallback. Sprint 6 uses **1,000 accepted updates** as its fallback. Count accepted updates, never words or visible characters.
- If 500 updates accumulate and everyone leaves, they remain in PostgreSQL. The next load can reconstruct from the latest checkpoint and the remaining updates. Idle shutdown may prevent a timer from firing. Startup finds documents with pending updates and schedules a fresh checkpoint.
- Serialize all writers and compaction on the same document. In one transaction, lock the document, reconstruct the covered committed state, insert a complete version, delete only covered updates, then commit. Roll back both operations on failure. A writer waiting on the lock contributes to the next batch.
- Sequence IDs can be allocated before another transaction commits. A maximum ID by itself is unsafe as a commit boundary. With coordinated writes and atomic cleanup, we chose to omit last_update_id. Keep historical versions when compacting.

## Restore is a new event

An owner or editor selects a read-only preview. Validate the source belongs to that document. Preserve the current head, including pending committed updates, then append a new full-state version that points to the selected source. Coordinate this with edits and compaction. Notify connected editors after commit.

If version 105 is restored twice as rows 120 and 135, the reconnect marker changes from **120 to 135**. Comparing the source 105 would miss that second restore. Keep restoration records available for this check.

An old Yjs update merged into the current replica cannot generally undo later changes. Replace or rebuild the active document from the chosen state. Reset obsolete undo state and ensure the IndexedDB copy cannot silently reintroduce later edits. A restore closes the old room after commit. Every new editor handshake checks the latest restoration ID before exchanging updates. A mismatch resets the replica and undo manager. The discussion panel resolves its anchors again on the restored text.
