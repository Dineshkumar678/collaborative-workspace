# Sharing and authorization

[Handbook](../README.md) · [Schema](../database/README.md) · [Recovery after revocation](../sync/README.md)

**Sharing implemented in Sprint 3.** Access comes from ownership or a valid joined link. The server looks up the current role in PostgreSQL for protected operations. It never accepts a browser's proposed role as authority.

## Roles

| Capability | Viewer | Commenter | Editor | Owner |
| --- | --- | --- | --- | --- |
| Read, see discussions, export Markdown, preview history | Yes | Yes | Yes | Yes |
| Comment and reply | No | Yes | Yes | Yes |
| Resolve a thread | No | Only threads they started | Any thread | Any thread |
| Edit text and undo one's own edits | No | No | Yes | Yes |
| Save a labelled version or restore an earlier version | No | No | Yes | Yes |
| Rename, delete, issue or revoke links | No | No | No | Yes |

A user without any surviving grant loses access unless they own the document.

## Thread resolution permissions

**Agreed · decision 035.** Owners and Editors can resolve any thread in the document. A Commenter can resolve only a thread they started. Replying to someone else's thread grants no additional permission. Viewers cannot resolve threads.

For example, Priya and Rahul are Commenters. Priya asks a question and Rahul replies. Priya can close the discussion once satisfied with the answer. Rahul cannot close it. If Priya becomes a Viewer, she loses the ability to close it, even if her browser still displays the button.

For each resolution request, scope the thread to its document and verify the authenticated user's current role. For a Commenter, also compare their user ID with the [author of the opening comment](../database/README.md#thread-starter) identified by the [lowest comment ID within the thread](../database/README.md#identifying-the-opening-comment). A later reply cannot confer this permission. Apply the same rule to orphaned threads.

## Issue, preview and join

Each link has a [fixed role](../backend/README.md#sharing-link-roles). Issuing another link leaves existing grants unchanged. Anyone with the new URL can sign in and join until the owner revokes it. Sending it privately to Priya does not bind it to her account.

1. The server verifies ownership and the requested grant. Generate 32 random bytes with Node crypto and encode the token as base64url. A timestamp, user ID or sortable row ID is unsuitable as a bearer secret.
2. Return the new URL once for copying. Store only its SHA-256 digest as 32 binary bytes. Keep raw links out of persistent logs. The owner sees each link’s role, member names, count and revocation control. A lost URL requires a fresh link. Existing grants continue until independently revoked.
3. Hash the presented token and find the link. Show the role before joining. Sign in only when necessary. Revalidate on join because the owner may revoke while the preview is open.
4. Insert the user and link once. Five opens yield one membership. Opening two different links yields two grants. Later sign-ins retain each membership until revoked.
5. Check ownership first. Otherwise compute the highest enum role over this user's current links to this document. A forged `role=editor` query parameter has no effect. No membership means no document content.

## Worked example

Dinesh owns D1. Priya joins L1 (Viewer) and L2 (Editor). Rahul joins L2. Both people can edit.

| Action | Priya | Rahul | Dinesh |
| --- | --- | --- | --- |
| Initial access | Editor | Editor | Owner |
| Revoke L2 | Viewer through L1 | Access lost | Owner |
| Revoke L1 | Access lost | Access lost | Owner |

The owner deletes one scoped link row. PostgreSQL cascades to the matching membership rows. Both accounts survive. No per-user revocation feature, blocklist, cached effective role or revoked_at column. A new grant through another valid link remains possible.

## Active editors and races

- Serialize permission-sensitive writes and revocation for the same document. Check access before accepting each edit in the document queue. HTTP discussion and history mutations check roles inside a transaction. A check at socket connection time alone leaves a stale writer.
- After commit, recheck the room's connected users. Downgrade permissions or detach those without access. Refresh the dashboard and stop further content delivery to removed users. The small room size makes a full recheck reasonable.
- A forbidden HTTP write receives 403. Forbidden editor updates receive a `denied` message with status 403. Disabling a toolbar alone cannot enforce a role.
- On reconnect, check access before receiving pending edits or returning document data. Preserve rejected local work separately for copying. Do not send a fresh server copy to a user with no read permission.

**Trade-off.** Per-write database validation costs a round trip. It keeps revocation rules in one place. Revisit caching only if measurements warrant the added invalidation logic.
