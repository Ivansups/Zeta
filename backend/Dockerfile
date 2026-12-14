FROM ghcr.io/astral-sh/uv:python3.13-bookworm-slim
WORKDIR /app

ENV UV_COMPILE_BYTECODE=0
ENV PYTHONUNBUFFERED=1
# Two of the four pypi.org edge IPs are unreachable from the prod host, so a
# request can hang ~30s before uv retries. The default budget of 3 x 30s is not
# enough to survive three bad draws while resolving the build backend.
ENV UV_HTTP_TIMEOUT=300

# curl is used by container healthchecks
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-install-project

COPY alembic.ini ./
COPY migrations ./migrations
COPY src ./src

RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev

RUN useradd -u 10001 -m appuser && chown -R appuser:appuser /app

USER appuser

EXPOSE 8000

# Call the virtualenv binaries directly: `uv run` would resolve and install the
# dev dependency group on every container start, which needs network access.
CMD ["sh", "-c", ".venv/bin/alembic upgrade head && .venv/bin/uvicorn backend.main:app --host 0.0.0.0 --port 8000"]

HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=15 \
    CMD curl -sf http://localhost:8000/health | grep -q '"status":"ok"' || exit 1
