# Run Folio locally

[Overview](README.md) · [Architecture](ARCHITECTURE.md) · [Testing](TESTING.md)

Choose **Docker Compose** for a single-command setup or **Node.js and PostgreSQL** to run the server directly. Both serve the frontend and API from one port. No GCP credentials or external services are required. Commands use Bash or Zsh. On Windows, use WSL with Docker integration for these commands.

## Prebuilt Docker Hub image

[**Docker Hub setup guide**](docs/docker-hub/README.md) · Start Folio, test collaboration and troubleshoot local setup.

For a local demo, start Docker and run the [one-command quick start](README.md#quick-start-with-docker-hub). It downloads the [Compose configuration](compose.hub.yaml) and pulls the public [Folio image](https://hub.docker.com/r/dineshkumar678/folio-workspace) for Linux AMD64 or ARM64. The release tag `b61aced` corresponds to [the application source](https://github.com/Dineshkumar678/collaborative-workspace/tree/b61aced). The app needs PostgreSQL, so use Compose to start both services together.

To keep the configuration for later, run these commands in a new folder instead.

```sh
curl -fsSL https://raw.githubusercontent.com/Dineshkumar678/collaborative-workspace/main/compose.hub.yaml -o compose.yaml
docker compose up -d --wait
docker compose ps
```

Open [Folio](http://127.0.0.1:8080). If port 8080 is occupied, use `WORKSPACE_PORT=8090 docker compose up -d --wait` and open port 8090. Use the same port and browser profile to access offline edits. For standalone Compose, replace `docker compose` with `docker-compose`.

Run `docker compose down` from that folder to remove the containers. The named volume retains your data. Run `docker compose up -d --wait` again to restart. The demo uses project name `folio-demo` and its own volume, separate from the source build. PostgreSQL stays inside the Docker network. The included development password and display-name sign-in are for local sample data only.

## 1. Get the source

Clone the public repository with Git. No GitHub account is required.

```sh
git clone https://github.com/Dineshkumar678/collaborative-workspace.git
cd collaborative-workspace
```

If you have a ZIP, extract it and open a terminal in the folder containing `package.json`, `compose.yaml` and `Dockerfile`. Run every command from that folder. The first build needs internet access to download dependencies and container images.

## 2A. Docker Compose

Install Docker Desktop or Docker Engine with a current Compose v2 and Buildx. Start Docker and check that the server responds.

```sh
docker info
docker compose version
docker compose up --build -d --wait
docker compose ps
```

If your machine provides `docker-compose version` instead, use `docker-compose` in place of `docker compose` throughout. See [troubleshooting](#troubleshooting) for a missing Buildx plugin.

Both `postgres` and `app` should report **healthy**. The [Compose configuration](compose.yaml) initializes a PostgreSQL 16 database and role named `folio` on the first boot. The development password is scoped to this local configuration. PostgreSQL is only reachable inside the Compose network. The app waits for PostgreSQL, applies pending migrations and serves the Vite build with Express.

**Inspect the database** from the repository root. No local PostgreSQL client is required.

```sh
docker compose exec -T postgres psql -U folio -d folio -c '\dt'
docker compose exec -T postgres psql -U folio -d folio -c 'SELECT name FROM schema_migrations ORDER BY id;'
```

Expect eight application tables plus `schema_migrations`. On a fresh database the second command lists six entries from `001_create_users` through `006_document_versions`. The [schema guide](ARCHITECTURE.md#database) maps files to tables. Skip to [step 3](#3-check-the-app).

## 2B. Node.js and PostgreSQL

Use this alternative if you want to run the application directly. Install Node.js 22.16 or later in the 22.x line with npm, PostgreSQL 16 and its `psql` client. Start your PostgreSQL service. The examples assume a local server on port 5432. You need a database administrator who can create a role and database.

```sh
node --version
npm --version
psql --version
psql -U postgres -d postgres
```

If your installation uses a different administrator, substitute that role. At the `psql` prompt, create a dedicated login and database once. Enter a new local password when prompted by `\password`.

```sql
CREATE ROLE folio_local LOGIN;
\password folio_local
CREATE DATABASE folio_local OWNER folio_local;
\q
```

In the same terminal where you will start Folio, set the connection details. The password prompt below keeps the password out of shell history. Do not commit credentials.

```sh
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=folio_local PGDATABASE=folio_local
export LOCAL_HTTP=true PORT=8080
printf 'Local database password: '
read -r -s PGPASSWORD
printf '\n'
export PGPASSWORD
psql -c 'SELECT current_database(), current_user;'
npm ci
npm run build
npm start
```

Leave this terminal running. The server listens on all interfaces, so use a trusted local environment. For an existing database, use a writable current schema where the application role can create tables and indexes. The [migration runner](server/migrate.ts) applies pending SQL before listening. Each file and its history entry commit in one transaction. An error stops startup. Fix the cause and restart to retry the failed file.

## 3. Check the app

From a second terminal run the health check or open its URL in a browser.

```sh
curl -fsS http://127.0.0.1:8080/api/health
```

Expect `{"ok":true}`. This checks HTTP availability. To verify database writes, open [Your workspace](http://127.0.0.1:8080), sign in with a unique test name, create a document and type a sentence. Wait for **Saved**, return Home and reopen the document. Continue with the [collaboration walkthrough](TESTING.md).

## 4. Stop and restart

- **Compose** — run `docker compose down`. The named `workspace-data` volume retains PostgreSQL data. Run `docker compose up -d --wait` to return, or add `--build` after changing source. Keep the same project name and port. Adding `--volumes` to the down command permanently deletes this project's database volume.
- **Native Node.js** — press Ctrl+C. Run `npm run build` after source edits and `npm start` in the configured shell. The database service has its own lifecycle. Use `unset PGPASSWORD` when finished.

## Configuration reference

Folio reads environment variables from the process. There is no application-level `.env` loader. Compose supplies its own database settings.

| Variable | Used by | Value |
| --- | --- | --- |
| `WORKSPACE_PORT` | Compose | Host port, default 8080. The app container still listens on 8080 |
| `COMPOSE_PROJECT_NAME` | Compose | Optional project name for isolated containers and volumes. Default is `folio-postgres` |
| `PGHOST`, `PGDATABASE`, `PGUSER` | Server and migrations | Required. Compose uses `postgres`, `folio` and `folio` |
| `PGPORT`, `PGPASSWORD` | PostgreSQL client | Default port 5432 and the password set for the local role |
| `PORT` | Native server | HTTP port, default 8080 |
| `LOCAL_HTTP` | Server | Set to `true` for HTTP on your machine. Cloud Run uses secure cookies |
| `BASE_URL` | Integration and browser tests | Default `http://127.0.0.1:8080`. Match the actual port |
| `CHROME` | Browser tests | Set to `1` for installed Google Chrome. Leave unset for Playwright Chromium |

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| GitHub says repository not found | Check the repository URL or download the [source ZIP](https://github.com/Dineshkumar678/collaborative-workspace/archive/refs/heads/main.zip) |
| Docker daemon unavailable | Start Docker and retry `docker info` |
| Unknown Compose command | Check `docker-compose version`. Use the standalone executable if it reports v2 |
| Missing `docker-buildx` | Install or enable Buildx. On engines that still support the classic builder, the tested standalone fallback is `DOCKER_BUILDKIT=0 docker-compose up --build -d --wait` |
| Port already allocated | Set `export WORKSPACE_PORT=18081` before Compose, or `export PORT=18081` before native startup. Open `http://127.0.0.1:18081` and set `BASE_URL` accordingly for tests |
| App unhealthy or migration failed | Run `docker compose logs --tail 100 app postgres`. For native setup check the role, password, database owner and active schema. Preserve existing data |
| Name already in use | Use a distinct name or sign out of the other session. Closing a tab leaves the session active |
| Offline work seems missing | Reopen the exact original origin, profile and account. Look for **Sync blocked** in the document or on Your Documents. Avoid clearing site data while edits are pending |
