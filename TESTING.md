# Verify Folio

[Setup](SETUP.md) · [Architecture](ARCHITECTURE.md) · [Screen guide checklist](docs/requirements/README.md)

## Two-person walkthrough

Use a disposable document. Start [locally](http://127.0.0.1:8080) or open the [public demo](https://folio-1047559536788.asia-south1.run.app). Use two independent browser profiles with different test names. Two tabs in one profile share a session. For offline restart tests, use a normal persistent profile. A localhost link works only on the machine running Folio.

| Step | Action | Expected result |
| --- | --- | --- |
| 1. Sign in | In A enter a unique name. In B try the same name with different capitalization, then use another name | B sees the conflict below the field and can continue with the second name |
| 2. Create | A creates a document, renames it to Workshop and types `ABCDE`. Wait for Saved | B cannot see the private document. A can find it by title in Grid and List after returning Home |
| 3. Invite | A chooses Share, Edit, Create link and Copy. B opens the URL and chooses Open document | B sees the invitation role and joins. Both editors show the participants. Reopening Share shows B once under the link |
| 4. Collaborate | A types on a new line while B adds text elsewhere. A uses Undo and Redo | Both see the same changes and named cursors. A’s undo leaves B’s text intact |
| 5. Discuss | A selects `CD` and clicks the comment icon. B replies. A inserts text before the quote and follows the passage link | Selection alone allows copying. The thread follows the passage and displays names and posting times. Removing the passage retains the orphaned quote. Resolve shows a green check and struck-through messages |
| 6. Save and restore | A opens History, saves a version called Baseline, edits again and waits at least 30 seconds without typing. Preview Baseline and restore it | A preview is read-only. Confirmation restores both editors. The replaced text remains available through history |
| 7. Export | Choose Export and open the downloaded Markdown file | It contains the displayed document text. Comments and cursor labels are excluded |
| 8. Check roles | B joins a View link while keeping Edit. A revokes only the Edit link | B first retains Edit, then becomes a Viewer with read-only content. Export and history remain available |
| 9. Commenter | B joins a Comment link. B starts a discussion and replies to one A started | B can resolve their own thread but cannot resolve A’s or change document text |
| 10. Clean up | A revokes the remaining links, then cancels and finally confirms deletion of the disposable document | B loses access. Cancelling keeps the document. Confirming removes it from A’s list after reload |

## Offline merge and recovery

Use a fresh shared document with Edit permission for B. For a manual disconnect, take only B offline in browser developer tools, or disable networking on B’s separate device. Leave A online.

1. Both profiles open the same saved text `ABCDE`. Wait for **Saved** in both.
2. Take B offline and check the banner. B deletes `D` and sees `ABCE` with pending work. A inserts `X` after `A` and sees `AXBCDE`.
3. Reconnect B. Both should converge to `AXBCE` and return to Saved. Reopen the document to confirm persistence.
4. Repeat with a different local edit. This time A revokes B’s only editing link before B reconnects. B should see **Sync blocked**. Check **Copy** and **Download Markdown** against the complete local text. Cancel **Discard**, reopen the browser and verify the changes remain. Confirm **Discard** and verify the banner stays gone after reload. If B loses all access, the banner appears on Your Documents. A’s document should remain unchanged.

The automated offline suite also closes and relaunches a persistent browser while offline. A private window can discard local storage on close. Keep the same origin, profile and unexpired session.

## Automated checks

Use a disposable local database. Tests create sample users and documents. Follow [SETUP.md](SETUP.md) to start Compose, then use a second terminal at the repository root with Node.js 22.16 and npm. Set `BASE_URL` to your actual localhost origin if you changed ports. Use the same Compose project name as the running stack.

```sh
npm ci
npm run check
docker compose exec -T app node --input-type=module < tests/migrations.mjs
node tests/smoke.mjs
node tests/collaboration.mjs
```

If you use standalone Compose, substitute `docker-compose` above. For browsers, either run `npx playwright install chromium` or set `export CHROME=1` to use an installed Google Chrome as CI does.

```sh
npx playwright test tests/browser.spec.ts
node tests/offline.mjs
node tests/guide.mjs
```

| Check | What success means |
| --- | --- |
| `npm run check` | TypeScript and Vite build successfully and the Node session tests pass |
| `migrations.mjs` | Locking, constraints, repeat startup, rollback and retry pass in a temporary schema. A deliberate SQL failure exercises rollback. Look for the final pass message |
| `smoke.mjs` | HTTP serving, concurrent sign-in, legacy cookie rejection and sign-out work |
| `collaboration.mjs` | Two clients converge, reopen saved data and respect role changes |
| `browser.spec.ts` | Browser journeys pass, including grid previews, responsive layouts, document actions, comments and restore |
| `offline.mjs` | Five restart scenarios cover merge, restore, downgrade, revocation and deletion |
| `guide.mjs` | Local typing samples complete within one second and presence samples within two seconds. Selection, role and offline banner checks pass |

The [workflow](.github/workflows/ci.yml) runs these stages on pushes and pull requests. For failures, run `docker compose ps`, inspect `docker compose logs --tail 100 app postgres` and confirm the test origin matches the running application. See the [extended test plan](docs/testing/README.md) for additional edge cases.
