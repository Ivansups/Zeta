# frontend

Веб-приложение: Next.js (App Router), TypeScript, Tailwind. Только клиент — авторизация, сессии и данные целиком на стороне backend.

Владелец: Шелудько. Telegram Mini App — отдельный роут этого приложения, его делает Ульянченко.

```bash
pnpm install
pnpm dev                              # http://localhost:3000
pnpm lint && pnpm typecheck && pnpm test
```

### Тема

CSS-переменные и TS-константы генерируются из `packages/theme/src/tokens.ts`:

```bash
pnpm theme:css     # пересобрать артефакты после правки токенов
pnpm theme:check   # проверить рассинхрон (запускается и в тестах)
```

## Переменные окружения и Docker ARGs

| Переменная / ARG | По умолчанию | Описание |
|---|---|---|
| `API_URL` | `http://localhost:8000` | Базовый URL бэкенда для Route Handler прокси (`src/app/api/...`) |
| `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` | *пусто* | Имя Telegram-бота: виджет авторизации и deep-link инвайтов (Next.js build ARG / ENV) |
| `NEXT_PUBLIC_TELEGRAM_MINI_APP_NAME` | *пусто* | Короткое имя Mini App из BotFather; включает ссылку `t.me/<bot>/<app>?startapp=…` в карточке инвайта |
| `NEXT_PUBLIC_ENABLE_DEV_LOGIN` | `false` | Включение тестового входа в dev-режиме (Next.js build ARG / ENV) |
| `PORT` | `3000` | Порт HTTP-сервера |
| `HOSTNAME` | `0.0.0.0` | Хост HTTP-сервера |

## API-прокси

Route Handler `src/app/api/[...path]/route.ts` проксирует `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` и `OPTIONS` на backend. В `.env.local` задайте `API_URL` как origin FastAPI, например `API_URL=http://localhost:8000`. Запрос клиента к `/api/health?verbose=1` уйдёт на `http://localhost:8000/health?verbose=1`; токены и остальные прикладные заголовки передаются backend без локальной авторизации или базы данных.

## UI-компоненты

- `AppShell` — общий desktop/mobile-каркас и навигация; принимает `active` и дочерний контент.
- `ScheduleDashboard` — расписание на день или неделю, выбор подгруппы и запуск создания ДЗ.
- `LessonCard` — карточка пары с домашним заданием; общая для веб-расписания и Mini App.
- `HomeworkBoard` — канбан домашних заданий по датам занятий с фильтром подгруппы; статусы ДЗ намеренно отсутствуют по ТЗ.
- `HomeworkEditor` — форма ручного создания ДЗ и режим черновика с помощником; изменения передаются через `onSave`.
- `AdminPanel` и `ThemeSettings` — административные действия и настройки, изолированные от каркаса.

Компоненты получают данные через props или клиентские API-вызовы и не должны обращаться к PostgreSQL напрямую. Новые экраны собирайте из этих компонентов, сохраняя существующие классы и типы из `src/lib`.

## Переиспользование в Telegram Mini App

Mini App остаётся отдельным роутом этого Next.js-приложения, поэтому визуальные компоненты и типы можно импортировать напрямую из `src/components` и `src/lib`. Для Mini App:

1. Используйте `ScheduleDashboard`/`HomeworkBoard` как содержимое собственного Telegram-каркаса; `AppShell` подключайте только если нужна веб-навигация.
2. Оставляйте запросы относительными (`/api/...`), чтобы они проходили через тот же proxy и единый backend-контракт.
3. Учитывайте WebView: сохраняйте крупные touch-targets, не полагайтесь на hover и обрабатывайте safe-area в оболочке Mini App.
4. Telegram `initData` и токены обрабатываются backend-контрактом; UI-компоненты не реализуют собственную авторизацию.

## Роут `/tg-app`

`src/app/tg-app/page.tsx` — точка входа Mini App. SDK `telegram-web-app.js` подключается в корневом layout (`src/app/layout.tsx`, `strategy="beforeInteractive"`), поэтому `window.Telegram.WebApp` определён к моменту гидрации. Компонент `TelegramMiniApp` при монтировании берёт `initData`, вызывает `ready()`/`expand()` и отправляет `POST /api/auth/telegram/webapp` с телом `{"init_data": "..."}`. Ответ backend (`user.display_name`) показывается в шапке, а access/refresh-токены остаются в httpOnly cookie, которые выставляет backend через proxy. Отдельного логина и хранения токенов на клиенте нет.

Вне Telegram (обычный браузер) SDK сообщает `platform: "unknown"`, и роут показывает подсказку открыть приложение через бота: `initData` там отсутствует, авторизация невозможна. Дни недели переключаются кнопками и горизонтальным свайпом по карточке дня; расписание и ДЗ загружаются через `/api/schedule/week` и `/api/homework`.
