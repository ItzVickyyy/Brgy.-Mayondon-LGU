# 07 · Developer Guide

How the team works: where to start, branching and releases, reviews, testing, database and API changes, running the system locally, the sample-data database, and the recipe an AI assistant uses to build patches. Open items carry a `(D-xx)` tag ([08-Open-Decisions.md](08-Open-Decisions.md)).

## 1. Where to start

1. This index: [README.md](README.md). Project and scope: [01](01-Project-and-Scope.md). Architecture and the offline LAN deployment: [06](06-Architecture-and-Deployment.md).
2. **Before changing anything, read [10-Decisions-Already-Made.md](10-Decisions-Already-Made.md)** (do not revert what it lists) and the rules for the area you touch in [13-What-the-Code-Depends-On.md](13-What-the-Code-Depends-On.md).
3. The root [README](../README.md) has the short setup and project layout; section 8 below has the full local-run steps.

**Team.** Vic John O. Salen Jr. (leader, full stack: coordination, deployment, authentication, technical decisions) · Justin Adrian P. Reboton (backend and technical writer: APIs, models, migrations, backend tests, accurate docs) · Jean Mervin G. Fajardo (full stack: UI/UX, responsive layouts, frontend behaviour, API integration). These are areas of ownership, not permission to ignore other code: discuss changes that cross frontend, backend, database or deployment **before** coding, tell Vic early if you fall behind, and be able to explain what you implemented.

**Until the architecture is validated at the client site:** update the docs when a decision is confirmed, record open questions instead of guessing (host computer, LAN access, full-access accounts, backups), and never describe the LAN preparation as production-ready or verified.

## 2. Branching and releases

- **`master`** holds the application code **and** the documentation (since `draft/admin-portal` was merged into it on Nov 7, 2026, PR #9; D-08). The Version 1 demo runs from it. `draft/admin-portal` is fully merged and not ahead; it can be deleted.
- **`Foundation`** is frozen as a read-only reference: do not commit to, rename or delete it, and do not merge it into `master` without an explicit team review.
- **`Production`** (capital P, created Nov 16, 2026) is the release branch. **Installed barangay computers update themselves from it** at night, or at once when an administrator presses Update in the notification bell (`scripts/update-watcher.ps1`, `scripts/auto-update.ps1`; [11](11-Host-Checks.md) section H). A push to `Production` is a release to the real office: never push work in progress, never force-push, and record the commit.
- **Working now:** cut a short-lived `feature/`, `fix/`, `hotfix/`, `docs/` or `chore/` branch from `master` (one task per branch), open a pull request, merge after the checks pass. Code and docs may change in the same PR. The owner's patch workflow (a `BMIRMS-Patch-<n>.patch` applied to a clone) is described in the handover file `BMIRMS-V20.md`, kept outside the repository.

**Feature workflow:** check the task against client-approved requirements → start from the latest `master` → implement the smallest complete change with tests and docs → run the checks → open a PR (what, why, how tested, known limits) → a teammate reviews (never approve your own PR) → fix feedback, wait for CI, merge → resolve conflicts deliberately and re-run affected checks.

**Release workflow:** confirm `master` matches client-approved requirements → run the full checks → move `Production` forward only (fast-forward, e.g. `git push origin master:Production`) → note the commit hash in the release record and be available that day. Avoid a migration in an update the office installs by itself at noon: a migration cannot be rolled back automatically. A branch named `Production` proves nothing is deployed; the first automatic update on a computer without `.installed-commit` reinstalls the approved version even if identical, so test a real second update ([11](11-Host-Checks.md) section H check n).

**GitHub ruleset for `Production`** (re-created Nov 29, 2026): Active, with "Restrict deletions" and "Block force pushes" ticked. Do **not** tick "Require a pull request" or "Restrict updates" while the owner releases with the push above. Keep the GitHub accounts of everyone who may push to `Production` on two-factor.

**Hotfix:** branch `hotfix/<name>` from `Production`, make and test the smallest safe fix, PR to `Production`, then make sure it is also in `master`. Not for unfinished features.

**History and clones.** The repository history was rewritten on Nov 29, 2026 to remove a database dump, certificates, `.env` files and the barangay's Word forms. Every commit hash from before is gone; **re-clone, never `git pull`, any clone made earlier**, and find a patch by the number in its commit message `(patch n)`. Never commit dumps, backups, `.env*` (except the two examples), certificates, keys or Word/Excel/PDF files with resident data; search history by **file type**, not only by folder name. A leak means rewriting history again, which needs the owner's written approval.

## 3. Review and pull-request checklist

- Addresses a clear task, invents no client requirement, stays in scope.
- Backend, frontend, integration and end-to-end tests added or updated.
- Lint, type checks, builds and tests pass locally, and CI passes for the PR's **exact commit**.
- Migrations and the regenerated API client are included when applicable.
- Docs updated where behaviour, setup, decisions or workflows changed.
- No secrets, real resident information or private client data.
- The description explains the change and its test evidence. Do not merge on a failing check; fix it or document why it is unrelated and get the team's agreement.

## 4. Testing

```bash
cd backend && uv run pytest                      # backend tests
cd frontend && bun run lint && bun run build     # lint + type-check + build
```

`bun run lint` only reports; `bun run lint:fix` applies what Biome can fix (review the diff). A few very dense files (`formatter.includes` in `frontend/biome.json`) are not reformatted: edit them with small exact changes. The route tree is generated during the build, so **build first**, then `bunx tsc -p tsconfig.build.json --noEmit`; ignore pre-existing formatting noise on lines you did not touch. Run Docker Compose and Playwright checks when a change touches container setup, full-stack integration, authentication, routing or user workflows. Documentation-only changes need no build or tests.

Print and form specs that need no login (`frontend/tests/`): `print-data`, `print-overlay`, `print-calibration`, `print-load`, `photo-upload`, `issuance-schema`; run with `bunx playwright test tests/<file>`.

## 5. Database and API changes

**Models:** review the impact on existing data, then
```bash
cd backend
uv run alembic revision --autogenerate -m "describe the change"
uv run alembic upgrade head
```
Autogenerate is a starting point: inspect the migration, test upgrades on a development database, coordinate schema changes, never test with real resident data. **API routes or schemas:** check callers, update tests, then from the repository root run `bash scripts/generate-client.sh` and review the diff.

**Editable lookup lists.** Purposes, addressed offices, educational attainments, streets, associations, valid IDs and sectors are readable by any signed-in user; only users with `LOOKUPS_MANAGE` (staff and administrators) add, rename or delete. Names use `LookupNameIn` (trimmed, 1–150 characters). Each change writes an audit event (for example `issuance_purpose.create`, `.rename`, `.delete`). A purpose referenced by an issuance cannot be deleted (409); issuances store the purpose id, so a rename changes the label on existing records and reports. Clearance and Indigency share the purposes list; Residency hides three assistance-only names by name (`residencyExcludedPurposes`), so renaming one removes it from that exclusion. `AddressedOffice` (Indigency `addressedToOffice` combobox, still free text) and `EducationalAttainment` (Jobseeker select; six initial choices from the original form) are suggestions: `IssuanceIndigency.addressed_to_office` and `IssuanceFirstTimeJobseeker.educational_attainment` are text snapshots, so changing a list affects future forms only and never rewrites an issued certificate.

## 6. Rules for contributors

Never commit `.env`, credentials, tokens or production secrets (`.env.example` holds names and placeholders only). No real resident data, screenshots with personal data or client records in issues, fixtures, commits or docs; use clearly fictional data. Least privilege; validate input and enforce authorization **on the backend**. Follow the Data Privacy Act of 2012. Full checklist: [05](05-Roles-Security-and-Privacy.md). **Never paste passwords, `.env` contents or real resident data into an AI assistant.**

## 7. Using an AI assistant

Read [10](10-Decisions-Already-Made.md) first and paste only what is needed (this guide, [01](01-Project-and-Scope.md) for scope, [06](06-Architecture-and-Deployment.md) for technical work); state your milestone and role; paste the relevant file or error; check answers against the instructor's guide and the client-approved requirements. The assistant must not invent requirements, deadlines, rubrics or client facts (say what is unknown and ask), should explain and review rather than only dump code so students can defend their work, prefers small tested modules, and flags scope creep early. The sandbox recipe for assistants that deliver patches is section 10.

## 8. Run the system locally (Windows PowerShell)

For development with separate backend and frontend terminals. **Do not enter real resident information.**

**Software:** Windows 10/11 64-bit; [Docker Desktop](https://www.docker.com/products/docker-desktop/) (start it first; WSL 2 backend); [Git for Windows](https://git-scm.com/download/win); [uv](https://docs.astral.sh/uv/getting-started/installation/) (the project needs Python 3.14; `uv` can provision it); [Bun](https://bun.sh/docs/installation); Edge or Chrome. No Node.js or separate PostgreSQL needed. Verify with `docker --version`, `uv --version`, `bun --version`, `git --version`.

1. **Open the project.** `git clone https://github.com/ItzVickyyy/Brgy.-Mayondon-LGU.git`, open the folder, check `git branch --show-current` (use `master`) and `git status`.
2. **Create `.env`** from the repository root if missing: `if (-not (Test-Path .env)) { Copy-Item .env.example .env }`. The database URL and `POSTGRES_PASSWORD` must match. The `changethis` placeholders warn and are for local setup only.
3. **Start PostgreSQL:** `docker compose up -d db`, then `docker compose ps`; wait for `db` to be healthy. A first-start "database `app` does not exist" followed by `CREATE DATABASE` and a healthy service is normal.
4. **Backend dependencies** (second terminal): `Set-Location .\backend`, `uv sync`.
5. **Migrate and create the admin** from `backend`: `uv run alembic upgrade head`, `uv run python app/initial_data.py` (admin from `FIRST_SUPERUSER` / `FIRST_SUPERUSER_PASSWORD`); check with `uv run alembic current`. (`uv run bash scripts/prestart.sh` may fail on Windows with `alembic: command not found`.)
6. **Start the API:** `uv run fastapi dev`: API at `http://127.0.0.1:8000`, docs at `/docs`. Playwright and any two browsers sharing the admin login need `SINGLE_SESSION_PER_ACCOUNT=false` in `.env` (default is on: a newer sign-in signs the older one out; `compose.override.yml` and the backend tests already turn it off).
7. **Start the frontend** (third terminal, repository root): `bun install`, `bun run dev`; open `http://localhost:5173/`.
8. **Log in** with `FIRST_SUPERUSER` / `FIRST_SUPERUSER_PASSWORD`. There is no public sign-up. If something fails, check the browser Console (F12), both terminals and `http://localhost:8000/docs`.

**Stop:** `Ctrl+C` in the terminals; `docker compose stop db` keeps data. **Never run `docker compose down -v`** unless you mean to delete the local database volume. Local development uses plain `docker compose` (loads `compose.override.yml`); the **client install must use `-f compose.yml`** ([06](06-Architecture-and-Deployment.md)).

| Problem | What to do |
|---|---|
| Command not recognized | Finish installing, reopen PowerShell |
| `alembic: command not found` | From `backend` run `uv run alembic upgrade head`, then `uv run python app/initial_data.py` |
| Database connection error | Check `docker compose ps`, db logs and `.env` |
| Frontend loads, API fails | Keep the backend running; check its terminal and the browser Console/Network tabs |
| Port in use | Stop the other process; do not change ports without updating related config |
| Migration error or multiple heads | Stop and share the full error; never delete migrations, reset the database or force a migration |

## 9. The development database (sample data)

The real system holds real residents. For development, testing and screenshots use a
second, completely separate stack with made-up data. It has its own project name
(`mayondon-dev`), database volume, image (`backend-dev`), backups folder
(`backups-dev/`) and ports, so nothing you do there can reach the real data.

| | Real system | Development stack |
|---|---|---|
| Compose project | `brgy-mayondon-lgu` | `mayondon-dev` |
| Database | `app` on port 5432 | `app_dev` on port 5433 |
| Address | `http://127.0.0.1:8001` / HTTPS | `http://127.0.0.1:8002` |
| Settings file | `.env` | `.env.dev` (copy of `.env.dev.example`) |
| Backups | `backups/` | `backups-dev/` |

### Start it

```powershell
cd C:\Users\vocjo\Projects\Brgy.-Mayondon-LGU
.\scripts\dev-db.ps1 up
```

If Windows says "running scripts is disabled on this system", start every `.ps1` in this file like this: `powershell -ExecutionPolicy Bypass -File .\scripts\dev-db.ps1 up`.

The first run copies `.env.dev.example` to `.env.dev`, builds the `backend-dev` image,
starts the database, creates the two sample accounts and adds the sample data
(8 streets, 10 officials, 400 residents, about 6 in 100 archived). Open
`http://127.0.0.1:8002`. Other commands: `down` (stop, keep the data), `reset` (delete the
sample database and make a new one), `psql`, `logs`.

### Rules

- Never copy real resident data into this stack. Sample names are invented but common
  names can match real people by chance.
- `python -m app.sample_data_cli` refuses to run unless the database name ends in `_dev`,
  and refuses when residents already exist.
- Run the backend tests only against the development database. Their cleanup deletes all
  residents, issuances and accounts. `tests/conftest.py` refuses a database that is not
  named `*_dev` or `*_test` (the CI runner and `ALLOW_TESTS_ON_THIS_DATABASE=1` are the only
  exceptions).

### Work on the code against the sample database

Anything you start on your own Windows computer reads the real `.env`, which points at
the REAL database on port 5432. Override it in that PowerShell window first:

```powershell
$env:DATABASE_URL = "postgresql://postgres:dev-sample-db-password@localhost:5433/app_dev"
cd backend
..\.venv\Scripts\python.exe -m pytest tests          # tests, on the sample database
..\.venv\Scripts\python.exe -m fastapi dev app/main.py --port 8003   # a backend with hot reload
```

Add `$env:SINGLE_SESSION_PER_ACCOUNT = "false"` in the same window before starting a backend
for browser tests: the rule "one account, one computer" is on by default and would sign the
shared test login out whenever another browser signs in. The pytest run turns it off itself.

For the Vite dev screen (`bun run dev` in `frontend`), set
`$env:VITE_API_URL = "http://localhost:8003"` (or `8002` to use the Docker sample backend)
in the window that starts it. Use the password from your `.env.dev` if you changed it.
After changing code, `.\scripts\dev-db.ps1 up` rebuilds the sample backend image.

## 10. AI assistant sandbox recipe

For an AI assistant working in a throw-away Linux sandbox (wiped between sessions) that delivers patches; not part of the product. It assumes the repository was cloned over HTTPS and PostgreSQL 16 can be installed there.

- **Setup:** clone over HTTPS (`git clone https://github.com/ItzVickyyy/Brgy.-Mayondon-LGU.git`; the repository is public); `npm i -g bun`; `uv sync --locked --package app` in `backend/`; `bun install --frozen-lockfile` in `frontend/`. PostgreSQL 16: `apt-get update`, `apt-get install -y postgresql postgresql-contrib`, `service postgresql start` (stops between turns); set the `postgres` password; create `apptest` (pytest) and `appdev` (Playwright server), both with `uuid-ossp`; run `alembic upgrade head` and `python app/initial_data.py` on `appdev`. Env: `DATABASE_URL`, `POSTGRES_*`, `FASTAPI_ENV=development`, `ENABLE_DEV_ROUTES=true`, **`ALLOW_TESTS_ON_THIS_DATABASE=1`**, `SECRET_KEY` (32+ bytes), `PROJECT_NAME`, `FIRST_SUPERUSER(_PASSWORD)`; keep them in a file and `. /path/env.sh` in **every** call. **Do not export `SMTP_HOST`/`EMAILS_FROM_EMAIL` when running pytest** (they enable e-mail, and `test_activity.py::test_account_changes_are_logged_without_passwords` and two other tests that patch `send_email` with `return_value=None` then fail with a `UserCreated` validation error); set them only for the Playwright API. `pwsh` for script tests: unpack `powershell-<v>-linux-x64.tar.gz` to `/opt/pwsh` and link it.
- **Lessons:** Playwright browsers are preinstalled: `export PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers` (`playwright install` does nothing). Start the API and servers with `setsid nohup <cmd> > log 2>&1 < /dev/null &` at the top level of a call, then `sleep`; never `pkill -f "vite --port"` (it kills the calling shell; use `pkill -f "[v]ite --port"`), and stop the API with `kill` of its pid. `frontend/.env` holds `VITE_API_URL=http://localhost:8000`, which a build bakes in and the page's CSP then blocks from `127.0.0.2` (breaks `plain-http-reminder`): build with `VITE_API_URL= bun run build`. The Vite dev server is too slow for the live-backend specs: test the production build served by the API with `PLAYWRIGHT_BASE_URL=http://localhost:8000`. `git stash -u` fails after `git add -N`; use `git worktree add` for a baseline copy (symlink `node_modules`). Backend CORS only allows port 5173. Reset the test database in its own call (`DROP DATABASE ... WITH (FORCE)`, create, `uuid-ossp`, `alembic upgrade head`, `initial_data.py`) and start the API in a separate call; doing both together times out. Never `cut -c` a log containing `›` or `─`; decode in Python.
- **Processes:** background processes can die when the tool call ends; a `setsid nohup` full-suite run survived between calls in the last session (poll the log with `sleep`). Full backend suite takes 4–6.5 min.
- **Frontend-only work:** mocked specs need only the built app on port 8000 (a tiny static server with `index.html` fallback is enough, decoding `%20` in file names). `bun run build` writes to `backend/app/frontend`; re-run after every frontend edit. Mocks: route `**/api/v1/**`; `/users/me` returns an admin; `/lookups/*` returns `[]`; `/dashboard` at least `{ total_issued: 0, by_document_type: [] }`; everything else `{ data: [], count: 0 }`; set `localStorage` `access_token`, `app-language`, `vite-ui-theme`. Run mocked specs with `--no-deps` (skips the login setup) and a root `.env` with `FIRST_SUPERUSER(_PASSWORD)`; `playwright/.auth/user.json` must exist. To check a print layout without a print dialog: stub `window.print`, then `page.pdf({ preferCSSPageSize: true })` or `emulateMedia({ media: "print" })`. Biome lives in the **root** `node_modules` (`../node_modules/.bin/biome`; `bunx` in a git worktree fetches another one). `tsc -p tsconfig.node.json` leaves an untracked `tsconfig.node.tsbuildinfo`: delete it.
- **Playwright rules:** use `expect(page).toHaveURL`, not `waitForURL`, right after `goto`; custom Select via `tests/utils/select.ts` `chooseOption`; never wait on a locator with `.catch`. Full runs need `MFA_ENCRYPTION_KEY`, `LIVE_API_*` (46 `issuance-live` tests, which leave data behind: separate `apptest` and `appdev`) and Mailpit on 8025. A `ZZ test` item left by a failed test must be deleted from `apptest`. `test_rotate_secrets` fails only on a trust-authentication database.
- **Playwright run recipe:** API on `appdev` with `SINGLE_SESSION_PER_ACCOUNT=false` (a bare `fastapi run` defaults to true and breaks the shared admin login): `uv run fastapi run app/main.py --port 8000` via `setsid nohup`, production build (`VITE_API_URL= bun run build`), then `PLAYWRIGHT_BASE_URL=http://localhost:8000 CI= bunx playwright test --project=chromium --workers=1`. Full suite ≈ 6 min at 2 workers on a clean database.
- **Mailpit:** `curl -sL -o /opt/mp/mp.tgz https://github.com/axllent/mailpit/releases/latest/download/mailpit-linux-amd64.tar.gz`, unpack (bare `mailpit` binary), start `./mailpit --disable-version-check` with `setsid nohup` (SMTP 1025, UI 8025); the API needs `SMTP_HOST=localhost SMTP_PORT=1025 SMTP_TLS=false EMAILS_FROM_EMAIL=noreply@example.com`; then `reset-password.spec.ts` runs.
- **Screenshots:** create `mayondon_dev` (uuid-ossp, `alembic upgrade head`, `initial_data.py`, `python -m app.sample_data_cli --residents 120`), run a second API on port 8001 against it (same production build, relative API address), sign in with `POST /api/v1/login/access-token`, put the token in `localStorage` `access_token` (plus `app-language`, `vite-ui-theme`) and shoot with Playwright from a script outside the repository (`createRequire('/tmp/<clone>/frontend/')` to load `@playwright/test`). Read PNGs with the image reader; build contact sheets with PIL. One page with `setViewportSize` is far faster than a new page per width. `app.sample_data_cli` needs a database name ending `_dev`; it makes residents, streets and officials but no issuances (a clearance needs a resident photo and a unique official receipt number).
- **Client regeneration:** export `openapi.json` with the command in `scripts/generate-client.sh` (needs the full env), then `bun run generate-client`; `openapi.json` is gitignored.
- **pip-audit:** `uv export --locked --format requirements.txt --no-hashes --no-dev --no-emit-project --package app --output-file /tmp/requirements.txt`, then `uvx --from pip-audit pip-audit -r /tmp/requirements.txt`.
- **Patch file:** `git add -N <new files>`, `git diff --binary > BMIRMS-Patch-<n>.patch`; prove it with `git apply --check` on a clean tree. If the previous patch is not pushed, build on top of it and say so. End with the command block at the top. Synthetic load: insert rows into `audit_log` with `generate_series` from a `.sql` file (a heredoc to `psql` mangles quotes).
