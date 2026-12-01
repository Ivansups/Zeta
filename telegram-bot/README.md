# telegram-bot

Тонкий клиент к платформе Zeta через Telegram Bot API (режим long polling).
Пакет не содержит собственной базы данных и бизнес-логики, взаимодействует исключительно через REST API бэкенда Zeta.

Владелец: Ульянченко Даниил (@DLqwerty).

## Требования

- Python >= 3.13
- Менеджер пакетов `uv`
- Токен Telegram-бота от [@BotFather](https://t.me/BotFather)

## Локальный запуск

1. Перейдите в каталог пакета:
   ```bash
   cd telegram-bot
   ```

2. Установите зависимости:
   ```bash
   uv sync
   ```

3. Создайте `.env` файл на основе шаблона:
   ```bash
   cp .env.example .env
   ```
   Укажите ваш `BOT_TOKEN` в файле `.env`.

4. Запустите бота:
   ```bash
   uv run python -m telegram_bot.main
   ```

## Переменные окружения

| Переменная | По умолчанию | Описание |
|---|---|---|
| `BOT_TOKEN` | *Обязательно* | Токен бота от BotFather |
| `BACKEND_BASE_URL` | `http://localhost:8000` | Базовый URL API бэкенда Zeta |
| `BACKEND_TIMEOUT` | `10.0` | Таймаут HTTP-запросов к бэкенду, секунд |
| `WEB_APP_URL` | `http://localhost:3000` | URL веб-приложения Zeta для входа и онбординга |
| `POLLING_TIMEOUT` | `30` | Таймаут long polling запросов (сек) |
| `LOG_LEVEL` | `INFO` | Уровень логирования (`DEBUG`, `INFO`, `WARNING`, `ERROR`) |
| `TELEGRAM_PROXY_URL` | *None* | Опциональный reverse proxy для Telegram Bot API (например, Cloudflare Worker) |
| `DRAFT_TTL_SECONDS` | `900` | Время жизни черновика ДЗ до автосброса, секунд |
| `QUESTION_THROTTLE_SECONDS` | `3.0` | Минимальный интервал между вопросами одного пользователя, секунд |

## Сценарии

- **Ввод ДЗ текстом.** Староста или помощник отправляет сообщение, начинающееся с «ДЗ» (например, `ДЗ матан: номер 12 к среде`). Бот показывает карточку черновика с кнопками «Подтвердить», «Редактировать», «Отмена». Запись создаётся только после подтверждения.
- **Вопросы студентов.** Сообщения-вопросы («что задали на неделю?») уходят в LLM через бэкенд и возвращаются структурированным списком заданий по дням. Частые запросы троттлятся.
- **Расписание.** Команда `/schedule` (или кнопка «Расписание») показывает недельное расписание группы и подгруппы пользователя.

  Ограничения текущей версии, пока бэкенд не отдаёт нужные данные:
  - **Чётность недели.** Параметр `parity` не передаётся, поэтому бэкенд возвращает обе недели. Каждая пара помечается «числитель»/«знаменатель»/«каждая неделя» вместо фильтрации по текущей неделе.
  - **Подгруппа.** Если у профиля не указана подгруппа, показываются пары обеих подгрупп с явным предупреждением в ответе.

> Контракты `POST /auth/telegram/bot`, `POST /homework/parse-from-text`, `POST /homework/confirm-draft` и `POST /llm/ask` реализованы в `backend` (FastAPI). В тестах клиента бота используются моки httpx.

## Mini App

Кнопка «Открыть Zeta» в `/start` открывает Mini App по адресу `{WEB_APP_URL}/tg-app`,
если `WEB_APP_URL` — публичный `https`-origin. Для `http://` (локальная разработка)
кнопка остаётся обычной ссылкой: Telegram не открывает Mini App по `http`.

Что нужно настроить вне репозитория:

1. `WEB_APP_URL` — публичный `https`-origin фронтенда без пути, например
   `https://zeta.example.com`. Домен должен отдаваться с валидным TLS-сертификатом.
2. BotFather: `/setmenubutton` → URL `https://<домен>/tg-app`; при желании
   `/newapp` — отдельная ссылка `t.me/<bot>/<app>` и вкладка Apps в профиле бота.
   Whitelist домена (`/setdomain`) для Mini App не нужен, но он нужен Login
   Widget на `/login` и инвайт-страницам — не удаляйте его.
3. `TELEGRAM_BOT_TOKEN` в `backend` — токен **того же** бота: `initData`
   подписывается его токеном, иначе `POST /auth/telegram/webapp` вернёт 400.
4. `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` во `frontend` — username этого бота
   (используется виджетом входа на `/login`).

Страница Mini App — `frontend/src/app/tg-app`; SDK `telegram-web-app.js`
подключается в корневом layout со стратегией `beforeInteractive`, поэтому
`window.Telegram.WebApp` уже доступен к моменту гидрации. Авторизация идёт через
`POST /api/auth/telegram/webapp` (прокси на бэкенд), бэкенд проверяет подпись
`initData`.

Локально Mini App по `http://localhost` не открывается: поднимите туннель
(`cloudflared tunnel --url http://localhost:3000`) и укажите его `https`-адрес
в `WEB_APP_URL`.

## Тестирование и линтинг

Согласно `AGENTS.md`, перед коммитом все проверки должны быть чистыми:

```bash
uv run pytest
uv run ruff check .
uv run ruff format --check .
uv run mypy .
```
