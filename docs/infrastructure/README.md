# Infrastructure and operating limits

[Handbook](../README.md) · [Run and verify](../../README.md) · [Architecture note](../../infra/architecture.md)

These settings were recorded during the earlier setup. They describe the last known environment, not a live inventory or current bill. This documentation pass did not query or modify GCP.

## Recorded topology

```text
Local machine     Docker Compose ── Express image ── PostgreSQL 16 + named volume
GitHub push/PR    GitHub Actions ── build + tests ── Compose + smoke + Playwright
Public release    Cloud Build ── Artifact Registry ── Cloud Run ── Cloud SQL
                                                          └── Secret Manager
```

| Resource | Recorded choice | Why it exists |
| --- | --- | --- |
| Project | `folio-collab-dk-1223`, billing linked, Mumbai `asia-south1` | Keep assignment resources separate and services in one region |
| Cloud Run | Public demo `folio`, min 0, max 1, 60-minute request timeout, 1 CPU, 512 MiB, concurrency 80 | One image serves frontend, API and WebSockets. Simplifies small in-memory rooms |
| Cloud SQL | `folio-pg`, PostgreSQL 16, single-zone db-f1-micro, 10 GB SSD, database `folio`, application role `folio_app` | Durable relational state, constraints and transactions. Limited capacity and no multi-zone failover |
| Service identity | `folio-api`, Cloud SQL Client limited to the assigned instance and Secret Accessor scoped to `folio-db-password` | Let the runtime connect to its database through the Cloud SQL socket without project-wide secret access |
| Cloud Build and Artifact Registry | Build and retain container images for a separate release | Release a known version independently of CI |
| Cloud Logging | Service output and troubleshooting | Diagnose failures without logging tokens, cookies or document text |

The [public demo](https://folio-1047559536788.asia-south1.run.app) serves the sign-in screen directly. Revision `folio-00019-mpp` served application commit `68c1135` at the last release check. The original private rollout is historical. The [source repository](https://github.com/Dineshkumar678/collaborative-workspace) is public. Document access still requires a Folio session and ownership or a joined link.

## Why keep managed services?

We considered one Compute Engine VM running Docker and PostgreSQL. A single host would make process placement explicit and could reduce some costs, but would transfer operating system updates, disk recovery, database backups, HTTPS, restart management and deployment work to us. The existing managed path was already in place. Keeping it avoided migration work during a short evaluation.

Scaling Cloud Run to zero does not stop Cloud SQL charges. Long-lived WebSockets can keep compute active. Database compute, disk, backups, image storage, builds and network usage can contribute to cost. No exact current price is assumed. After evaluation, review retained data, active services and billing before deciding what to shut down. No teardown is scheduled here.

## Cloud Run and live rooms

- A WebSocket stays attached to the process that accepted it. Extending the request timeout reduces routine reconnects. Network changes, deploys, restarts and the timeout can still interrupt it. The browser must reconnect, reauthorize and exchange missing state.
- Two different instances cannot see each other's in-memory connections. Even with max 1, instance overlap can occur around replacement or deployment. The demo assumes one active room host and accepts that live fan-out may lag during overlap. Durable storage and reconnect repair missed changes. There is no implemented distributed room guarantee.
- If multiple instances become necessary, evaluate a shared notification channel so each room host learns of commits and revocations. Database polling every second adds load while idle. Ordinary competing consumers on one subscription would not broadcast to every instance. No broker is in scope today.
- Zero minimum instances and request-bound execution complicate a 30-second snapshot timer after the last client leaves. Startup schedules checkpoints for documents with outstanding updates. Immediate persistence protects accepted edits even if the history checkpoint is late.

## Delivery boundaries

[compose.yaml](../../compose.yaml) exposes the app on localhost port 8080 by default, configurable with WORKSPACE_PORT. PostgreSQL is internal to the Compose network. The [Dockerfile](../../Dockerfile) builds and tests the app and runs the production image as a non-root user.

[GitHub Actions](../../.github/workflows/ci.yml) uses Node 22 and a local disposable database. It runs on pushes and pull requests and contains no deployment step. Cloud Build, the Cloud Run release and live smoke checks run separately. Verify the intended revision and keep a known-good rollback target before any future release.
