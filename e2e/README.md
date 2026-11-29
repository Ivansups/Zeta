# e2e

Playwright suite for the Zeta web app. Manual steps live in
[`docs/testing-playbook.md`](../docs/testing-playbook.md); this package only
automates the core flows.

## Prerequisites

Both servers must be running (the suite never starts them):

```bash
# backend — dev login must be enabled
cd backend
DEV_LOGIN_ENABLED=true uv run uvicorn backend.main:app --port 8000

# frontend
cd frontend
pnpm dev
```

`frontend/.env.local` must contain `NEXT_PUBLIC_ENABLE_DEV_LOGIN=true` so the
dev-login button renders.

## Run

```bash
cd e2e
pnpm install
pnpm exec playwright install chromium   # once
pnpm test
```

Target another host with `E2E_BASE_URL=http://localhost:3000 pnpm test`.

## How auth works

`tests/auth.setup.ts` runs first: it clicks the dev-login button once and saves
cookies to `playwright/.auth/user.json`. Every spec reuses that storage state,
so specs never log in themselves. Delete the file to force a fresh session.
