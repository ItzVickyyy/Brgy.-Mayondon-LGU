FROM oven/bun:1 AS frontend-build

WORKDIR /app

COPY package.json bun.lock /app/
COPY frontend/package.json /app/frontend/

WORKDIR /app/frontend

# --frozen-lockfile: build exactly the library versions in bun.lock (the ones that
# were tested), and stop if bun.lock and package.json disagree (decision 72).
#
# The cache folder is named explicitly (patch 427), so the mount does not depend on where the
# image keeps bun's cache by default. It only saves time when bun.lock changed (otherwise this
# whole layer is reused); the same cache-mount pattern is used for uv below.
RUN --mount=type=cache,target=/bun-cache \
    BUN_INSTALL_CACHE_DIR=/bun-cache bun install --frozen-lockfile

COPY ./frontend /app/frontend

ARG VITE_API_URL=

RUN bun run build


# The slim variant (decision 77): no compilers or build headers, because every library in
# uv.lock comes as a ready-made Linux wheel except dkimpy, which is plain Python.
FROM python:3.14-slim

ENV PYTHONUNBUFFERED=1

# PostgreSQL client tools for database backups (D-35). pg_dump must be the same
# major version as the database server (postgres:18 in compose.yml), and Debian
# ships an older one, so the tools come from the PostgreSQL project's own
# repository. Keep POSTGRES_CLIENT_VERSION in step with the image in compose.yml.
ARG POSTGRES_CLIENT_VERSION=18
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc --fail \
        https://www.postgresql.org/media/keys/ACCC4CF8.asc \
    && . /etc/os-release \
    && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" \
        > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-${POSTGRES_CLIENT_VERSION} \
    && rm -rf /var/lib/apt/lists/*

# Install uv
# Ref: https://docs.astral.sh/uv/guides/integration/docker/#installing-uv
COPY --from=ghcr.io/astral-sh/uv:0.9.26 /uv /uvx /bin/

ENV UV_COMPILE_BYTECODE=1
ENV UV_LINK_MODE=copy

# The real system carries no test or lint tools (pytest, mypy, ruff, coverage...):
# a smaller image with less in it (decision 73). Development builds turn them on
# through compose.override.yml (INSTALL_DEV_TOOLS=true), which scripts/test.sh needs.
ARG INSTALL_DEV_TOOLS=false

WORKDIR /app/

ENV PATH="/app/.venv/bin:$PATH"

RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=uv.lock,target=uv.lock \
    --mount=type=bind,source=pyproject.toml,target=pyproject.toml \
    if [ "$INSTALL_DEV_TOOLS" = "true" ]; then \
        uv sync --frozen --no-install-workspace --package app; \
    else \
        uv sync --frozen --no-install-workspace --no-dev --package app; \
    fi

COPY ./backend/scripts /app/backend/scripts
COPY ./backend/pyproject.toml ./backend/alembic.ini /app/backend/
COPY ./backend/app /app/backend/app
COPY --from=frontend-build /app/backend/app/frontend /app/backend/app/frontend
# Patch 436: update.ps1 reads this from the RUNNING container before it reports success.
COPY ./frontend/build-info.json /app/backend/build-info.json

RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=uv.lock,target=uv.lock \
    --mount=type=bind,source=pyproject.toml,target=pyproject.toml \
    if [ "$INSTALL_DEV_TOOLS" = "true" ]; then \
        uv sync --frozen --package app; \
    else \
        uv sync --frozen --no-dev --package app; \
    fi

WORKDIR /app/backend/

# Bind to all container interfaces so the published port is reachable from
# trusted office computers on the local network.
# Every start first brings the database up to date (see
# backend/app/migrate_on_start.py), then runs CMD. A command given by
# "docker compose run" or by compose.override.yml is run after that step too.
ENTRYPOINT ["bash", "scripts/entrypoint.sh"]

CMD ["fastapi", "run", "--host", "0.0.0.0", "--port", "8000", "--workers", "2"]
