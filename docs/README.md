# Folio handbook

[Overview](../README.md) · [Local setup](../SETUP.md) · [Architecture](../ARCHITECTURE.md) · [Testing](../TESTING.md)

[Technical guide (PDF)](Folio-Technical-Guide.pdf) · [Technical guide (Markdown)](Folio-Technical-Guide.md)

Folio supports all five assignment areas. The [architecture overview](../ARCHITECTURE.md#database) maps the eight application tables to the six migrations. Use the topic pages for implementation details. Decisions and sprint notes preserve the history of earlier alternatives.

## Find one topic at a time

| I want to understand… | Start here |
| --- | --- |
| What the evaluator asked for and how to demonstrate it | [Requirements and ten screens](requirements/README.md) |
| Why we chose these tools and what alternatives cost us | [Decision log](decisions/README.md) |
| What shipped in each sprint | [Work log](log/README.md) |
| Browser state, editor, comments, undo and export | [Frontend architecture](frontend/README.md) |
| Session code, request handling, persistence and live rooms | [Backend architecture](backend/README.md) |
| How two offline writers converge and how recovery works | [Sync, snapshots and restore](sync/README.md) |
| How a link becomes a permission and what happens on revocation | [Sharing and access](access/README.md) |
| Columns, constraints, indexes and migrations | [Database architecture](database/README.md) |
| Docker, GCP, costs, CI and deployment limits | [Infrastructure](infrastructure/README.md) |
| How to verify a feature with two browsers | [Extended checks](testing/README.md) |
