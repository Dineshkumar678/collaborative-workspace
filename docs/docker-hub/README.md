# Run Folio locally with Docker Hub

[**Folio on Docker Hub**](https://hub.docker.com/r/dineshkumar678/folio-workspace) · [Image tags](https://hub.docker.com/r/dineshkumar678/folio-workspace/tags) · [View the Compose file](https://github.com/Dineshkumar678/collaborative-workspace/blob/main/compose.hub.yaml)

Run the collaborative workspace on your computer without cloning the repository or installing Node.js or PostgreSQL. Docker Compose starts the Folio app and PostgreSQL 16 together. Folio creates its database tables automatically.

## 1. Start Docker

Use Docker Desktop or Docker Engine with Compose v2. On Windows, use a WSL terminal with Docker integration enabled. On macOS or Linux, use Bash or Zsh. You need an internet connection for the initial download.

```sh
docker info
docker compose version
```

If the first command cannot connect, start Docker and try again. If your system provides the standalone `docker-compose` command, use it in place of `docker compose` below.

## 2. Start Folio with one command

```sh
curl -fsSL https://raw.githubusercontent.com/Dineshkumar678/collaborative-workspace/main/compose.hub.yaml | docker compose -f - up -d --wait
```

Wait for both `postgres` and `app` to report **Healthy**. The public image supports Linux AMD64 (Intel and AMD) and ARM64 (including Apple Silicon). Compose selects the correct architecture and uses `dineshkumar678/folio-workspace:6f1b46f` for a reproducible demo. The `latest` tag is also available.

## 3. Open the workspace

Open **[Folio at http://127.0.0.1:8080](http://127.0.0.1:8080)**. Enter a unique display name, select **Continue**, then **+ New document**.

To try collaboration, create an Editor link under **Share**. Open it in a private window on the same computer, enter a different name and type in either window. Both windows should show the edits.

Use sample data only. The app uses display names for sign-in and binds to the local computer. A link starting with `127.0.0.1` will not connect a friend on another device to this installation.

## 4. Stop and resume

Stop the demo and keep your documents with this command.

```sh
curl -fsSL https://raw.githubusercontent.com/Dineshkumar678/collaborative-workspace/main/compose.hub.yaml | docker compose -f - down
```

Repeat step 2 to resume. PostgreSQL data stays in the `folio-demo_workspace-data` Docker volume. Unsynced edits live in the browser. Wait for **Saved** before switching profiles or clearing site data.

## Troubleshooting

**Port 8080 is busy.** Run the command below and open [Folio on port 8090](http://127.0.0.1:8090). Keep using the same address and port to access browser-local edits.

```sh
curl -fsSL https://raw.githubusercontent.com/Dineshkumar678/collaborative-workspace/main/compose.hub.yaml | WORKSPACE_PORT=8090 docker compose -f - up -d --wait
```

- **The page does not open.** Check the [health endpoint](http://127.0.0.1:8080/api/health) on your chosen port. A working server returns `{"ok":true}`. Run `docker logs --tail 50 folio-demo-app-1` to inspect startup errors.
- **Only the image was downloaded.** The app also needs a database. Run step 2 to start both services with the required settings.
