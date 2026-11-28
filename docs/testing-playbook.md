# Testing Playbook

How to verify Zeta works — manually and automated. The automated suite is the
`e2e/` package ([`e2e/README.md`](../e2e/README.md)); this document covers the
full procedure, including what automation does not cover yet.

---

## 1. Prerequisites

| What | Command | Notes |
|---|---|---|
| PostgreSQL | `docker compose up -d db` | Port 5432, user/pass/db `zeta` |
| Migrations | `cd backend && uv run alembic upgrade head` | Must end at `head` |
| Backend | `cd backend && DEV_LOGIN_ENABLED=true uv run uvicorn backend.main:app --port 8000` | `DEV_LOGIN_ENABLED=true` is **required** for dev login |
| Frontend | `cd frontend && pnpm dev` | `frontend/.env.local` needs `NEXT_PUBLIC_ENABLE_DEV_LOGIN=true` and `API_URL=http://127.0.0.1:8000` |

Health check before anything else:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8000/health   # 200
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/login    # 200
```

> **Host matters.** Use one host consistently. The dev server blocks HMR from a
> host not registered in `allowedDevOrigins`, which looks like HMR errors and a
> flaky sidebar. Playwright targets `http://localhost:3000`.

---

## 2. Automated suites

Run all four; every one must be clean.

```bash
# backend
cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy . && uv run pytest

# frontend
cd frontend && pnpm lint && pnpm typecheck && pnpm test

# theme package (no generated files drift)
cd packages/theme && node scripts/generate.ts --check

# e2e — backend + frontend must already be running
cd e2e && pnpm test
```

Expected baseline (as of this branch): backend **205 passed**, frontend
**102 passed / 22 suites**, e2e **15 passed** (1 setup + 14 chromium).

### What e2e covers

| Spec | Checks |
|---|---|
| `auth.setup.ts` | Dev-login via the proxy, cookies saved to `playwright/.auth/user.json` |
| `auth.spec.ts` | Unauthenticated visitor → `/login`; shell renders when signed in; session survives reload |
| `schedule.spec.ts` | Filters (period/parity/subgroup), week strip, empty state, day↔week switch, every sidebar link |
| `homework.spec.ts` | Kanban columns (Просрочено/Сегодня/Завтра/Позже), by-day view + week nav, subgroup filter |
| `settings.spec.ts` | Profile name, dark/light theme on `<html data-theme>`, notifications switch |
| `admin.spec.ts` | Group-less student sees the create-group form; tab switching |

### What e2e does **not** cover (do these manually)

- Real Telegram Login Widget / Mini App auth (needs Telegram creds — out of scope
  for automation; widget runs in an iframe).
- Invite lifecycle end-to-end **as a second user** (create invite → open link in a
  fresh browser context → join → appears in the elder's student list).
- Excel schedule import (`Импорт Excel`): upload `.xlsx`, confirm parsed pairs
  and the "Расписание успешно импортировано" toast.
- Homework create/edit/delete, binding a homework to a schedule pair.
- Role changes (student ↔ helper ↔ elder) and the resulting permission changes.
- LLM endpoints (`Zeta AI`, `parse`) — need `LLM_API_KEY`; verify with mocks in
  backend unit tests instead.

---

## 3. Manual smoke walkthrough

Fresh browser, no cookies.

1. **Guard** — open `/`. Expect a redirect to `/login`.
2. **Login** — click *Войти в тестовом режиме (Dev Login)*. Expect redirect to
   `/`, sidebar shows *Тестовый пользователь · Студент*, the seeded user has no
   group so the schedule shows *У вас пока нет учебной группы* with a
   *Создать группу* link.
3. **Schedule** — toggle *День / Неделя*, *Все / Числитель / Знаменатель*,
   *Все / Подгруппа 1 / Подгруппа 2*. Click a day in the week strip; it becomes
   pressed. As a group-less user there are no manage buttons — expected.
4. **Homework** — open *Задания*. Four kanban columns render. Switch to
   *По дням недели*: week nav appears with *Текущая неделя*; step back one week
   and back with *Вернуться к текущей*.
5. **Admin** — open *Управление*. A group-less student lands on *Создать группу*
   with the form. Fill a name and submit (do this only on a disposable DB) →
   toast *Группа «…» успешно создана!*, user becomes elder, tabs switch to
   *Приглашения*.
6. **Settings** — open *Настройки*. Profile shows the signed-in name. Click
   *Тёмная тема* / *Светлая тема* — `document.documentElement.dataset.theme`
   changes. Toggle *Уведомления*.
7. **Group flow (needs a second identity)** — as the elder, create an invite for
   subgroup 1, copy it, open in a **private window** logged in as another
   dev user, confirm the invite page shows *Вы успешно вступили в группу!* and
   the new member appears under *Студенты*.

### Inviter / invitee on one machine

`DEV_LOGIN_TELEGRAM_ID` is fixed (default `156587029`), so a second dev user
needs its own backend run with a different ID, or a manually seeded row. Do not
expect two dev-login sessions on one backend to be different users.

---

## 4. Known issues (documented, not fixed)

- **Logout button does nothing.** `frontend/src/components/theme-settings.tsx` renders
  *Выйти из аккаунта* with no `onClick`. Backend `POST /auth/logout` exists and works,
  but the web app never calls it. Clear cookies manually to log out. Not covered by
  e2e on purpose.
- **Parallel `getMe` refresh race.** A page load fires several `/auth/me` calls; on
  an expired access token, concurrent 401s can each attempt a refresh and one can
  bounce to `/login` while another renews. Rare (15-min token), mitigated by the
  refreshed-cookie path, not yet deduped in `frontend/src/lib/api.ts`. e2e sidesteps
  it by reusing a freshly created `storageState` per run.
- **`frontend/AGENTS.md` / `CLAUDE.md` are regenerated by `next dev`** and are ignored
  in git — do not commit them.
- **Next.js security advisory.** The installed Next.js is flagged by
  `next upgrade --agent=security`; the dev server prints a reminder on start. Out of
  scope for this branch.

---

## 5. When something fails

| Symptom | First check |
|---|---|
| e2e setup fails clicking *Dev Login* | `DEV_LOGIN_ENABLED=true` on backend, `NEXT_PUBLIC_ENABLE_DEV_LOGIN=true` in `frontend/.env.local`, then restart `pnpm dev` |
| e2e setup redirected back to `/login` | `POST /api/auth/dev-login` returns non-200 — tail the backend log for the reason |
| Sidebar shows *Войти через Telegram* while the page body shows data | stale `playwright/.auth/user.json` or the `getMe` race above; delete the file and re-run |
| `503` / connection refused in e2e | backend or frontend not running on the expected ports; check hosts match |
| HMR websocket errors in the browser console | host not in `allowedDevOrigins`; switch to `localhost:3000` |
| Backend tests fail at `test_migrations.py` | DB not at `head` or not reachable — `uv run alembic upgrade head` |
