# [Изменение] LLM-функции, безопасность, Markdown-файнтюн ДЗ и inline AI UX

> **Change ID:** `implement-llm-features`  
> **Дата:** `2026-12-13`  
> **Итерация:** `После Итерации 4 (стабилизация и доработка перед релизом)` *(по Roadmap.md)*  
> **Затронутые пакеты:** `backend, frontend, mobile, telegram-bot`  
> **Связанные задачи:** `Task.md §7.1, §8`  
> **Архив OpenSpec:** `openspec/changes/archive/2026-12-13-implement-llm-features/`

---

## 1. Контекст и мотивация (Зачем?)
- **Проблема:** Парсинг ДЗ (`POST /homework/parse`) опирался только на regex-эвристики, а в веб-редакторе использовались неудобные 2 вкладки («Вручную» / «С помощником») с отдельным предпросмотром и скрытой на мобильных кнопкой `Zeta AI`. В LLM-интеграциях присутствовали проблемы безопасности и контрактов (prompt injection, отсутствие rate limit и лимитов длины/файлов, неэкранированный HTML в боте при пустом списке, формат `deadline` в `/llm/ask`, таймаут клиента бота 10s при `LLM_TIMEOUT=30s`, отсутствие фильтрации по подгруппе).
- **Обоснование:** Перевести разбор и улучшение текста ДЗ на LLM с форматированием в поддерживаемый вебом Markdown, сделать единый удобный UX с кнопкой «Улучшить с AI» рядом с полем описания (включая мобильные экраны и приложение) и закрыть выявленные уязвимости безопасности.

## 2. Что сделано (Что изменилось?)
- **`backend/`:**
  - `llm/client.py`: добавлены `max_tokens=1024`, exponential jitter на ретраях и ретраи в `ainvoke_text`.
  - `llm/prompts.py`: изоляция недоверенного ввода в `<cell>`, `<context>`, `<question>`, `<homework_text>` и промпт `build_homework_parse_prompt` для оформления ДЗ в поддерживаемый Markdown (`**жирный**`, `*курсив*`, `` `код` ``, списки `- `).
  - `llm/router.py`: фильтрация по `user.subgroup_number`, ISO-формат `deadline` в `HomeworkItemResponse`, валидация `1..1000` символов, проверка `verify_telegram_user_allowed` и per-user rate limit (`20 req/min`).
  - `homework/router.py` и `homework/schemas.py`: `POST /homework/parse` переведён на LLM (`HomeworkLLMParsed`) с regex-фоллбэком, лимитом `20 req/min`, ограничением `1..2000` символов и доступом для всех авторизованных пользователей.
  - `schedule/`: `.strip()` для `LLM_API_KEY` в `dependencies.py`, логирование ошибок в `llm_fallback.py`, лимит 50 LLM-ячеек на книгу в `excel_parser.py`, лимит 10 МБ на `.xlsx` в `router.py`, ограничения длины полей в `LessonCellExtraction`.
- **`telegram-bot/`:**
  - `client.py`: увеличен таймаут `ask_question` до `>= 35.0s`.
  - `formatters.py`: экранирование `html.escape(response.answer)` при пустых `items`.
  - `throttle.py`: очистка устаревших записей при превышении 1000 ключей.
  - `handlers/questions.py`, `onboarding.py`, `homework.py`, `main.py`: добавлена команда `/ask`, регистрация меню команд через `set_my_commands`, обновлена справка `/help`, защищён FSM от перехвата `/` команд.
- **`frontend/` и `mobile/`:**
  - `homework-editor.tsx`, `schedule-dashboard.tsx`, `homework-board.tsx`, `telegram-mini-app.tsx`, `globals.css`: убраны лишние вкладки, добавлена кнопка «Улучшить с AI» рядом с полем описания (с undo и мобильной адаптацией 44px).
  - `schedule-excel-modal.tsx`: счётчик «Распознано ИИ» и бейдж «ИИ» у строк, распознанных через LLM.
  - `mobile/HomeworkFormModal.tsx` и `mobile/services/api.ts`: кнопка «Улучшить с AI» рядом с полем описания и клиент `api.parseHomework`.

## 3. Архитектурные решения (Как?)
- **Модели данных и схемы:** добавлена Pydantic-схема `HomeworkLLMParsed` (`subject`, `description` в Markdown, `deadline_date`, `subgroup`), контракт `POST /llm/ask` выровнен по ISO-8601 для `HomeworkItemResponse.deadline`.
- **Логика и безопасность:** все недоверенные пользовательские и табличные данные обёрнуты в XML-разделители; для всех LLM-эндпоинтов настроены sliding-window rate limits и строгие ограничения длины входа/выхода; при сбое LLM сохраняется мягкий fallback на regex/эвристики.
- **Компромиссы (Trade-offs):** rate limiter хранится в памяти процесса (достаточно для single-instance деплоя, при масштабировании потребуется Redis); в мобильном приложении MD-описание пока отображается как обычный текст.

## 4. Спецификации и требования (OpenSpec Delta)
Синхронизированы в `openspec/specs/`:
- `llm-provider-adapter` — конфигурация провайдера и структурированный вывод;
- `llm-antispam-validation` — валидация и отклонение некорректного/спам-текста;
- `llm-homework-parsing` — групповой LLM-парсинг ДЗ с fallback на эвристики;
- `llm-student-qa-schedule` — ответы на вопросы студентов по ДЗ группы и подгруппы;
- `llm-rate-limit-audit` — per-user rate limiting и аудит/логирование;
- `web-homework-ai-ux` — единая точка создания ДЗ и inline AI-кнопка.

## 5. Выполненные задачи
- [x] Все 17 задач из `openspec/changes/implement-llm-features/tasks.md` выполнены, а также проведены дополнительный аудит безопасности, перевод на Markdown-файнтюн, адаптация под mobile/Mini App и фикс команд Telegram-бота.

## 6. Проверка и тестирование (QA)
- **Линтеры и форматирование:** `ruff check` / `ruff format --check` (`backend`, `telegram-bot`), `eslint` (`frontend`, `mobile`) — без ошибок.
- **Статическая типизация:** `mypy .` (`backend`, `telegram-bot`), `tsc --noEmit` (`frontend`, `mobile`) — без ошибок.
- **Тесты:** `backend` (`test_llm_client.py`, `test_bot_endpoints_unit.py`, `test_homework_parse_llm.py` — 16 passed), `telegram-bot` (97 passed), `frontend` (32 suites, 251 passed), `mobile` (7 suites, 54 passed).
