# Folio · Project handbook

Sprints 3 and 4 implement role-based sharing and collaborative Markdown editing. See the [release walkthrough](../README.md#sync-offline-edits-and-conflicts).

**Resume here.** Express serves the sign-in flow and React assets. Four of the [eight planned tables](database/README.md#target-relationships) exist in SQL migrations. The dashboard lists accessible documents. Owners can create, rename and delete documents. Open tabs receive change notifications.

**Sprint 2** · The dashboard loads [all accessible document summaries](backend/README.md#dashboard-list-size) in one request, [most recently updated first](backend/README.md#dashboard-ordering). [Rows stay in place during editing](backend/README.md#dashboard-stability-during-editing). React can [format relative times locally](frontend/README.md#relative-edit-times). Offer [manual retry on a failed first load](frontend/README.md#first-dashboard-load-failure). For document creation, see the [request body contract](backend/README.md#creation-request-body) and the [next discussion](log/README.md#next-discussion).

## Find one topic at a time

| I want to understand… | Start here |
| --- | --- |
| What the evaluator asked for and how to demonstrate it | [Requirements and ten screens](requirements/README.md) |
| Why we chose these tools and what alternatives cost us | [Decision log](decisions/README.md) |
| What has actually shipped and what is still undecided | [Work log and next discussions](log/README.md) |
| Browser state, editor, comments, undo and export | [Frontend architecture](frontend/README.md) |
| Session code, request handling, persistence and live rooms | [Backend architecture](backend/README.md) |
| How two offline writers converge and how recovery works | [Sync, snapshots and restore](sync/README.md) |
| How a link becomes a permission and what happens on revocation | [Sharing and access](access/README.md) |
| Columns, constraints, indexes and migration gaps | [Database architecture](database/README.md) |
| Docker, GCP, costs, CI and deployment limits | [Infrastructure](infrastructure/README.md) |
| How to verify a feature with two browsers | [Test and delivery plan](testing/README.md) |

## System at a glance

```text
Today
Browser (React) ─── HTTP + dashboard WebSocket ─── Express ─── PostgreSQL

Target
Browser                                        One Express service
React · CodeMirror 6 · Yjs ─── HTTPS ────────── sessions, documents, links, comments, versions
           │               └── WebSocket ───── document rooms, edits, cursors, presence
IndexedDB per user/document                           │
offline work and recovery                    PostgreSQL 16 via pg
                                             permissions, updates, versions, discussions
```

**Where truth lives** · PostgreSQL decides who may write and stores accepted changes. IndexedDB protects work that has yet to reach the server. The process holds live connections and presence. A browser must be able to rebuild after disconnection. A server must be able to rebuild after restart.

## How to keep context

- **Implemented** means there is code or a test in this checkout. **Recorded** refers to an earlier deployment or check, which may change independently.
- **Agreed** describes a design choice. **Proposed** describes a suggested approach. **Open** marks something to discuss before committing to it.
- For each decision, update the topic page and [decision log](decisions/README.md). When a feature ships, add its commit, checks and remaining gaps to the [work log](log/README.md). Keep the [project README](../README.md) accurate for reviewers.
- Discuss one choice at a time. Agree on the scope, then implement, test, review CI and verify the authorized deployment for that feature before moving on.

## Sprint 6

Sprints 5 and 6 add selection-based discussions and version history. The project README includes both walkthroughs.

## Sprint 7 offline editing

Sprint 7 adds offline restart, merge and copyable recovery drafts. See the [restart walkthrough](../README.md#sync-offline-edits-and-conflicts).
