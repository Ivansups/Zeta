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

`tests/fixtures.ts` overrides the `page` fixture: before every test it performs
a UI dev-login, so each test gets its own refresh-token family. Sharing one
saved session used to break later specs — creating a group bumps `token_version`
and invalidates the access token, after which contexts raced to rotate the same
refresh token and reuse detection logged them all out.

`waitForSessionRefresh` polls `/auth/me` until the app finishes rotating the
access token after such a bump. Tests that need a second user call dev-login
with an explicit `telegram_id` in a separate browser context; see
`tests/invite.spec.ts`.
