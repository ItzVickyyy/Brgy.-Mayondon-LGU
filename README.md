# Barangay Mayondon LGU – Web System

Final Project for **ITST301 Principles of Web Design**, **Integrative
Programming**, **Client-Server Technologies** and **Networking 2**. One system,
built for a real client: **Barangay Mayondon LGU, Los Baños, Laguna**.

BSIT major in Web and Mobile Application Development (WMAD) ·
Laguna State Polytechnic University – Los Baños Campus

| Member | Role |
|---|---|
| [Vic John O. Salen Jr.](https://github.com/ItzVickyyy) | Project Leader, Full Stack Developer |
| [Justin Adrian P. Reboton](https://github.com/jOstin-7) | Backend Developer, Technical Writer |
| [Jean Mervin G. Fajardo](https://github.com/JeanMervin) | Full Stack Developer |

> **Status:** the system runs from `master` and is released to barangay computers from the `Production` branch. Client interviews were held on October 19–20, 2026 and the Creative Brief is signed by the professor. The first real office installation, offline workflows, printing calibration and client sign-off are **not yet verified**. See [`docs/04-Architecture-and-Deployment.md`](docs/04-Architecture-and-Deployment.md), [`docs/01-Project-and-Scope.md`](docs/01-Project-and-Scope.md) and [`docs/README.md`](docs/README.md).

## Stack at a glance

FastAPI · SQLModel · local PostgreSQL · React · TypeScript · Vite ·
Tailwind CSS · shadcn/ui · Docker Compose for self-hosting. Full list in
[`docs/04-Architecture-and-Deployment.md`](docs/04-Architecture-and-Deployment.md).

## Run it locally

Requirements: [uv](https://docs.astral.sh/uv/) (Python environment and dependencies),
[Bun](https://bun.sh), and Docker for a local PostgreSQL database.

For local development with separate backend/frontend terminals, follow
[`docs/05-Developer-Guide.md`](docs/05-Developer-Guide.md) (section 8). For the proposed packaged LAN setup
that serves the frontend and API together, follow [`docs/04-Architecture-and-Deployment.md`](docs/04-Architecture-and-Deployment.md).
The LAN deployment guide is a preparation guide, not proof of a verified client installation.


**Installing on the server computer:** double-click `Install-Mayondon.cmd` (and `Update-Mayondon.cmd` for later versions; `Start-Mayondon.cmd` starts the program by hand if it is stopped, `Check-Mayondon.cmd` shows whether everything is fine). After installation the program also opens in the browser when the Windows user signs in, and installs the approved version (branch `Production`) by itself three times a day, at 5 PM, 1 AM and 9 AM (an administrator can also press Update in the notification bell). Details and checks: [`docs/08-Host-Checks-and-Testing.md`](docs/08-Host-Checks-and-Testing.md) section H.

Log in with `FIRST_SUPERUSER` / `FIRST_SUPERUSER_PASSWORD` from the root `.env`.
There is no public sign-up: an admin creates accounts from the **Admin** page.

### Tests and checks

```bash
cd backend && uv run pytest                      # backend tests
cd frontend && bun run lint && bun run build     # lint + type-check + build
```

## Team workflow

Read [`docs/05-Developer-Guide.md`](docs/05-Developer-Guide.md) for the full team workflow,
branching strategy, review checklist, testing guidance, and developer roles.

**Branches:**
- `master` holds the application code and the documentation; make changes on a short-lived `feature/`, `fix/`, `hotfix/`, `docs/` or `chore/` branch cut from `master` and open a pull request.
- `Production` is the release branch (capital P). Installed barangay computers update themselves from it, so only push tested, approved versions, never force-push it. See [`docs/05-Developer-Guide.md`](docs/05-Developer-Guide.md) section 2.
- `Foundation` is frozen as a read-only reference. Do not commit to, rename or delete it.

### Database and API changes

- Changed a model in `backend/app/models_*.py`? Create and inspect a migration:
  `cd backend && uv run alembic revision --autogenerate -m "what changed"`,
  then test it with `uv run alembic upgrade head`.
- Changed an API route or schema? Regenerate the typed client with
  `bash scripts/generate-client.sh` from the repository root.
- Never commit `.env`, passwords, secrets, or real resident data.

## Project layout

```
backend/    FastAPI app, database models, migrations, tests
frontend/   React app (branding in src/config/site.ts)
packages/   React Email templates for system emails
docs/       Project and scope, design, printing, security, deployment, developer guide, decisions
scripts/    Client generation and test helpers
```

## License

MIT, inherited from the
[Full Stack FastAPI Template](https://github.com/fastapi/full-stack-fastapi-template)
this project started from. See [LICENSE](LICENSE).
