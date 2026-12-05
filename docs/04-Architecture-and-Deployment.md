# 04 · Architecture and Deployment

The stack, how the system is put together, and the offline office-LAN deployment, backup and handover plan. **Status: preparation, not proof.** The first real office install is still to be run and recorded; step-by-step checks and the result sheet are in [08-Host-Checks-and-Testing.md](08-Host-Checks-and-Testing.md). Do not use real resident records until the client approves the design and security, backups and recovery are verified. Open items carry a `(D-xx)` tag ([07-Decisions.md](07-Decisions.md)).

## 1. Architecture

```mermaid
flowchart TD
    A[Office PC 1] -->|LAN, HTTPS or HTTP| H[Designated host computer]
    B[Office PC 2] -->|LAN, HTTPS or HTTP| H
    H --> F[React frontend served by FastAPI]
    F -->|Same-origin REST + JWT| API[FastAPI API]
    API --> DB[(Local PostgreSQL in Docker)]
    DB --> BK[Encrypted backups to a separate location]
```

- One designated office computer runs the frontend (served by FastAPI from the same origin), the backend and PostgreSQL in Docker. Other computers use a browser over the LAN and need **no** Git, Docker or PostgreSQL.
- The frontend calls only `/api/v1/...`. The typed client in `frontend/src/client` is **generated from the backend's OpenAPI schema** (`bash scripts/generate-client.sh`).
- Login uses JWT bearer tokens and Argon2 password hashes; sign-out revokes the token id in `revokedtoken`. Non-API pages carry a Content-Security-Policy (`_content_security_policy()` in `main.py`): if `frontend/index.html` gains another inline script or an outside resource, check the browser console for CSP errors. `/docs` and `openapi.json` exist only in development.
- No Vercel, Supabase or internet is needed for normal use; internet is needed **once** beforehand to download the repository, packages and images.
- This is LAN operation, not a database copy on every computer: if the host or the LAN is down, others cannot work until it is restored. The Docker volume `app-db-data` keeps data across restarts but **is not a backup**.

## 2. Stack

Exact versions are pinned in `uv.lock` and `bun.lock`; re-check before turnover.

| Layer | Technology |
|---|---|
| Backend | Python 3.14, FastAPI, Starlette/Uvicorn, SQLModel/SQLAlchemy, Pydantic, Alembic, psycopg 3, PyJWT, pwdlib (Argon2, bcrypt), emails + Jinja2 (disabled offline), httpx; Sentry SDK only if `SENTRY_DSN` is set (leave unset offline) |
| Frontend | React 19, TypeScript 6, Vite 8, Tailwind CSS 4, shadcn/ui + Radix, TanStack Router/Query/Table, React Hook Form + Zod, Axios with `@hey-api/openapi-ts`, Lucide icons, Sonner toasts, built-in light/dark theme |
| Database and hosting | PostgreSQL 18 in Docker Compose (data in `app-db-data`), FastAPI serving API and frontend on port 8000 |
| Tooling | uv, Bun, Ruff, mypy, ty, Biome, pytest + coverage, Playwright (`frontend/tests`), pre-commit, GitHub Actions (backend, Playwright, pre-commit, secret scan, Zizmor, Compose, offline verification, release archive), React Email (`packages/react-email`), Mailpit |

Branding (name, location, logo) is in `frontend/src/config/site.ts`. Key backend files: `backend/app/models_*.py` (tables), `api/routes/` (endpoints), `api/deps.py` (auth), `core/config.py` (settings), `alembic/versions/` (migrations). Do not change the stack or remove template modules because they seem unnecessary.

## 3. What is prepared

- Compose publishes the app port (default 8000); the image builds the frontend, and a guarded SPA fallback serves local assets and `index.html`, refuses unknown `/api` paths, and rejects paths that escape the frontend directory.
- SMTP and Sentry are off in the offline `.env` example.
- CI has an **offline deployment verification** job (internal Docker network, no egress, migrations, test admin, login route, token auth, no route to a public IP). It simulates offline behaviour; it does not replace a test on the client's LAN.
- Backup scripts have run on Windows hosts (Nov 15–16, 2026: encrypted backups, the scheduled task started by hand, the `decrypt --check` proof). `restore-db.ps1` and `test-backup-restore.ps1` have **not** been run on a Windows host (the smoke test runs in CI only).

## 4. Prepare the host

Assumption (unconfirmed, D-31): a **Windows 10/11 64-bit** PC that stays on during office hours (the brief lists a night-duty user), with enough disk, reliable power, Docker Desktop (licence for the client's use still to check, D-34) and the same LAN as staff. Before going offline, on a trusted computer: check out `master` (it holds code and docs; D-08), start Docker Desktop once, build the images while online, test with fictional data, then copy the package to the host. Never copy production passwords, private keys or real resident records into the repository or class materials.

**Normal installation** is `Install-Mayondon.cmd` (later versions: `Update-Mayondon.cmd`; manual start: `Start-Mayondon.cmd`; health: `Check-Mayondon.cmd`), which does the one-time setup, updates, start and check without typing commands: [08](08-Host-Checks-and-Testing.md) section H. The manual route below is for development and troubleshooting.

## 5. Configure and start (manual route)

From the repository root in PowerShell: `Copy-Item .env.example .env`, then set unique values for `SECRET_KEY` (random, at least 32 bytes), `POSTGRES_PASSWORD` (long, random, alphanumeric; avoid `@ : / #`), `FIRST_SUPERUSER`, `FIRST_SUPERUSER_PASSWORD` and `APP_PORT` (normally 8000). Leave SMTP, Sentry and external database settings empty. Never commit `.env` or paste it into chats or issues.

For a deployment, remove `FASTAPI_ENV=development` and `ENABLE_DEV_ROUTES=true` (the settings accept `development` or unset, not `production`). `ENABLE_DEV_ROUTES` is refused unless `FASTAPI_ENV=development` and opens the unauthenticated `POST /api/v1/private/users/`, so it must never be set on a real deployment. In development weak secrets only warn; default secrets or a signing key under 32 bytes stop start-up outside it.

**Always pass `-f compose.yml`** so the development services in `compose.override.yml` are not loaded:

```powershell
docker compose -f compose.yml config --quiet
docker compose -f compose.yml build
docker compose -f compose.yml up -d
docker compose -f compose.yml ps
```

Wait for `db` and `backend` to be healthy (`docker compose -f compose.yml logs --tail 100 db` / `backend`). The backend migrates the database at every start (`backend/scripts/entrypoint.sh` runs `backend/app/migrate_on_start.py`); when the database holds data and is behind, a safety copy `mayondon-premigrate-*.dump` is saved in `backups\` first ([08](08-Host-Checks-and-Testing.md) section F item 7). On first install create the first administrator once with `docker compose -f compose.yml exec backend python app/initial_data.py` (not automatic on purpose, and **not** a password reset; use the temporary-password procedure in [03](03-Security-and-Privacy.md)). Check `http://localhost:8000/api/v1/utils/health-check/`, then log in on `http://localhost:8000`; a healthy endpoint alone does not mean deployment is complete.

## 6. Office computers

1. Keep host and staff PCs on the same trusted private LAN; never expose the service to the internet. Reserve the host's address in the router (D-32).
2. Note the host's LAN IPv4 (`ipconfig`). Allow inbound TCP **8000 on the Private profile only** (`scripts/open-firewall.ps1`; with HTTPS, 443 and 80 instead). Never disable the firewall.
3. From another PC open `http://<host-IPv4>:8000`; test login, search, entry, printing, logout and simultaneous use.

HTTP on a private LAN is **not encrypted in transit**. HTTPS is the default for new installations (Caddy with its own certificate authority; `scripts/enable-https.ps1` switches an installed computer; use `https://<host-IPv4>` or a name such as `brgy-mayondon.test`; [08](08-Host-Checks-and-Testing.md) section G item 7). A private LAN does not replace authentication, least privilege or physical security (D-33).

## 7. Backup and restore (D-35)

- **App backups.** The backend container has the PostgreSQL 18 client tools and writes dumps to `/backups`, mounted from the host's `backups\` folder (git-ignored). `POST /api/v1/backups/` (administrator) makes one; every attempt goes to `backup_runs` and the Activity Log; each file is read back with `pg_restore --list` and given a SHA-256 checksum; only the newest `BACKUP_KEEP_COPIES` (default 14) are kept.
- **Command line and schedule.** `docker compose -f compose.yml exec -T backend python -m app.backup_cli` (exit 0 made, 1 failed, 2 could not start). `.\scripts\register-backup-task.ps1` registers a daily Task Scheduler task (time, `-CopyTo` external drive and copy count are parameters; `-Unregister` removes it) that runs `scripts\scheduled-backup.ps1`, writes `backups\last-run.json` and optionally copies the newest file to the other drive. It runs only while the Windows user is signed in. The first unattended daily run has not been reported.
- **Encryption (step 15).** When `backups\backup-public.pem` exists every backup is encrypted (`*.dump.enc`, X25519 + AES-256-GCM, `backend/app/core/backup_crypto.py`); only the private key file plus its passphrase, kept off the computer, opens one. Keep older private keys too, or backups made with older public keys cannot be restored. Set-up, restore and "prove it opens": [08](08-Host-Checks-and-Testing.md) section G.
- **Restore is deliberately not an app action** (it replaces the accounts and sessions of whoever clicked it and cannot report back). The screen only checks the file, logs the request and shows the `restore-db.ps1` command.

```powershell
# Create a backup
.\scripts\backup-db.ps1

# Restore: first back up the current database, then restore the chosen dump
.\scripts\backup-db.ps1
.\scripts\restore-db.ps1 -BackupFile ".\backups\mayondon-db-YYYYMMDD-HHMMSS-fff.dump"

# Prove backup and restore on a temporary database, never the app database
.\scripts\test-backup-restore.ps1
```

If Windows says scripts are disabled, run `powershell -ExecutionPolicy Bypass -File .\scripts\<name>.ps1 <options>` (the scheduled tasks and `.cmd` files already do). The restore script needs you to type `RESTORE`, checks that PostgreSQL can read the archive **before** stopping the backend, uses `pg_restore --exit-on-error` and restarts the backend only on success; `-Confirmation RESTORE` exists for automated tests. After a restore verify login, representative records and document generation; use only a backup from a compatible version. The smoke test creates a temporary database, changes a value, restores and checks it comes back; it stops the backend for a few seconds, so run it when nobody is using the program, and with encryption set up it passes `-AllowPlain` (the plain dump holds only the temporary test data and is deleted).

- **Still needed:** frequency, external-drive custody, retention, protection of backup files, restore responsibility and a recorded recovery test. A backup that stays on the host does not survive disk failure, theft, ransomware or deletion. A restore rehearsal on the real Windows host ([08](08-Host-Checks-and-Testing.md) section G, test data only) comes before anyone relies on it.
- **Replacing secrets.** `python -m app.rotate_secrets_cli` (run through `docker compose -f compose.yml run --rm -v "${PWD}:/work" backend ...`) replaces `SECRET_KEY`, the database password and the administrator password. `plan` (default) is a dry run; `apply` needs `--confirm ROTATE` and a backup from the last 2 hours, saves the old `.env` as `.env.before-rotation-<time>`, changes the database password first, proves it and puts the old one back if a later step fails; `rollback` restores both. It never prints a secret. Runbook: [08](08-Host-Checks-and-Testing.md) section G item 11. `--parts data-key` replaces the data-encryption key.
- **Data-encryption key.** `DATA_ENCRYPTION_KEY` in `.env` (through `compose.yml`; the installer makes it; `scripts/ensure-data-key.ps1` adds one to an installed copy that has none and `update.ps1` runs it; it never prints or replaces an existing key). `app/migrate_on_start.py` runs `encrypt_existing` after migrating. Migration `e8c3a5d1f726` only widens the column; downgrading decrypts first and stops untouched when the key does not match. `GET /system/data-protection` (`system.status`) reports `key_configured`, `plain_count` and `unreadable_count` to the bell.
- **Two-factor key.** Optional per person; needs `MFA_ENCRYPTION_KEY` in `.env` (empty = off). Last-resort server command: `docker compose -f compose.yml exec backend python -m app.account_recovery_cli` (`status`, `reset-mfa`, `reset-questions`, `reset-password`, `unlock`; the three resets need `--confirm RESET`). Details: [03](03-Security-and-Privacy.md) Part B, [08](08-Host-Checks-and-Testing.md) item 9.

## 8. Offline limitations

- **E-mail** (account set-up, recovery) needs SMTP and does not work offline; the local procedure is the temporary password plus security questions (D-12).
- **ID photo background removal:** never upload resident photos to an external service (D-18). The app removes the background in the browser with MediaPipe selfie-segmentation files served from our own server (`/vision/selfie-segmentation/`, copied from `node_modules` by `vite.config.ts`); `lib/photo-matting.ts` refines the low-resolution mask on the same computer (guided filter, edge pull-in, edge colours from the person, wall-strip removal), needing no extra files or internet. The camera needs `localhost` or HTTPS: plain `http://<LAN address>` blocks it.
- Fonts, icons and scripts must load offline (the packaged frontend uses local assets). The custom `/docs` page uses CDN Swagger assets and need not work offline (D-37). Download and test updates before taking the host offline; never rely on live package downloads at the barangay.
- **Disk encryption (step 15):** the database, `backups\`, `.env` and photos sit readable on the host's disk, so turn on BitLocker (or Device encryption) for the project and Docker data drives and keep the recovery key off the computer (TPM-only keeps the unattended restart of D-36; a PIN is stronger but needs a person after every restart). Steps: [08](08-Host-Checks-and-Testing.md) section G item 8.
- **Availability:** others depend on the host; agree who restarts it, applies updates and handles hardware failure (D-36). Import spreadsheets only after agreeing field mapping, duplicate handling, validation and retention (D-19).

## 9. Packaging and updates

The GitHub repository is the team's **development workspace**; the barangay computer needs no clone, and a private repository does not protect files already downloaded elsewhere. Keep development credentials on team computers, keep the real `.env` only on the host with secrets different from development, and never put GitHub tokens, SSH keys or real resident data in a package or doc.

**What the office computer gets (decision 70).** Automatic update downloads GitHub's archive of the `Production` commit; the `.gitattributes` allowlist limits it to program files (build inputs and office scripts; no tests, CI files, documents, README, licence, Word templates, `sample_data_cli.py`, `test-backup-restore.ps1`, `compose.override.yml`, `compose.dev.yml`, `packages/` or developer scripts; decision 86). A new top-level file or folder is **not** shipped until listed there. For a USB update make the folder with `git archive --format=zip -o mayondon-release.zip <commit>` (not by copying the clone) and run `Update-Mayondon.cmd -From <extracted folder>`. After changing the allowlist run `sh scripts/verify-release-archive.sh --build`; CI (`release-archive.yml`) builds the image from the archive on every push. `update.ps1` then runs `scripts/prune-release.ps1` to remove files older versions left behind (decision 71; `-DryRun` lists them).

The image build is locked (decision 72: `uv sync --frozen`, `bun install --frozen-lockfile`) and holds only what runs the program (decision 73: test and lint tools only with `INSTALL_DEV_TOOLS`). Container logs are capped at 3 files of 10 MB; the database has 60 seconds to shut down cleanly (decision 74). Docker images make the repository unnecessary on the host but do **not** make the software impossible to copy.

Host rules: do not publish the PostgreSQL port to the LAN; keep the firewall on; no credentials in shortcuts, scripts or launch commands; separate production secrets and accounts; limit Windows admin access and access to deployment files and database storage.

**Ownership and handover:** before turnover agree with the instructor and client what source code, deployment files, documentation, support and usage rights are handed over. The repository is MIT-licensed (inherited from the template). No hidden access, no dependence on the students' personal accounts; the client keeps legitimate access to its records (D-30).

## 10. Daily startup

**Goal:** staff never run terminal commands. A target, not a verified capability.

Turn on the host and sign in to Windows as required → Docker and the containers start → wait until the app is ready → open the shortcut (`http://localhost:8000` on the host, `http://<host-LAN-IP>:8000` or the HTTPS address elsewhere) → staff sign in. The host may also be a clerk's workstation.

- A Compose restart policy restarts containers when Docker starts; it does **not** make Docker Desktop launch at Windows boot. **Decision (D-34):** plan for Docker Desktop to start at Windows **sign-in** and say in the user manual that someone must sign in to the host first; do not promise availability before sign-in until a real reboot test passes; consider another runtime only if it fails. `scripts/register-start-task.ps1` helps after a power cut.
- A shortcut does not start the server; opening it before the app is healthy shows a connection error. Never store admin credentials in a shortcut or script.

## 11. Acceptance checklist before client deployment

- [ ] Client approves the LAN hosting arrangement and the host computer; the brief and these docs reflect the offline model.
- [ ] The system starts after a host reboot without internet, and a second computer works with the internet disconnected.
- [ ] Login, account management, records, printing and concurrent use work; host restart loses no data.
- [ ] No feature sends resident data or photos to an external service; e-mail-dependent workflows have an offline alternative.
- [ ] Windows Firewall and LAN access configured and reviewed.
- [ ] Backup **and** restore tested and recorded; scheduled and manual backups to the external drive configured or documented.
- [ ] Account model (six full-access vs roles) reconciled and enforced in the backend; permissions, password handling, training and Data Privacy Act reviewed with the client.
- [ ] Client **and** instructor approval recorded before real data is loaded.

This does not replace Instruments A and B, technology-transfer records, the signed Certificate of Utilization or the final report ([01](01-Project-and-Scope.md)).

**User manual (after deployment is verified):** explain how to turn on and sign in to the host, tell when the system is ready, open it on the host and other computers, what to do when the page does not load, who may restart the app or host, who to contact, and how to shut the host down safely. Docker commands belong only in an administrator troubleshooting section.
