# [Изменение] LLM-создание ДЗ в Telegram-боте для всех студентов и фиксы auth-флоу

> **Change ID:** `bot-llm-homework-for-all`  
> **Дата:** `2026-12-13`  
> **Итерация:** `После Итерации 4 (стабилизация перед релизом)` *(по Roadmap.md)*  
> **Затронутые пакеты:** `backend, telegram-bot, frontend`  
> **Связанные задачи:** `Task.md §7.1, §8`  
> **Архив OpenSpec:** `openspec/changes/archive/2026-12-13-bot-llm-homework-for-all/`

---

## 1. Контекст и мотивация (Зачем?)
- **Проблема:** Создание ДЗ в Telegram-боте (`ДЗ ...`) было закрыто только для ролей `elder`/`helper` и опиралось на regex-парсер `parse_text_to_draft`, который не понимал фамилии преподавателей и сокращения. Также в auth-флоу Mini App и бота были обнаружены логические разрывы (сброс сессии через 15 минут без `zeta-session=1`, редирект `OnboardingCard` на `/`, потеря сообщения об ошибке инвайта и лишний вызов LLM без `group_id`).
- **Обоснование:** Дать каждому привязанному студенту возможность отправлять ДЗ в бот с глубоким LLM-разбором по расписанию группы, наглядной карточкой предпросмотра и ролевым подтверждением, а также закрыть найденные дыры в бесшовной авторизации.

## 2. Что сделано (Что изменилось?)
- **`backend/`:**
  - `homework/router.py`, `homework/schemas.py`, `homework/service.py`: `POST /homework/parse-from-text` переведён на общий LLM-пайплайн (`HomeworkLLMParsed` + полное расписание группы: день, время, предмет, преподаватель, подгруппа), добавлены `1..2000` символов, rate limit (`20 req/min`), ранняя проверка `user.group_id` до вызова LLM и ролевое подтверждение (`status="pending"` для студентов, `status="approved"` для старост/помощников).
  - `llm/prompts.py` и `llm/router.py`: расписание группы (включая преподавателей и аудитории) передаётся как в разбор ДЗ, так и в `/llm/ask`.
- **`telegram-bot/`:**
  - `handlers/homework.py`, `formatters.py`, `keyboards/homework.py`, `client.py`, `api_models.py`: открыт доступ к `ДЗ ...` для всех участников группы, добавлена наглядная карточка предпросмотра (`Предмет`, `Срок сдачи`, `Подгруппа`, `Пара`, `Задание`), кнопки `✏️ Переписать` и `❌ Отменить` (с вызовом `POST /homework/cancel-draft`), уведомление о модерации для студентов и единая стилистика сообщений.
  - `keyboards/onboarding.py`: фильтрация loopback-URL (`localhost`, `127.0.0.1`, `::1`) в inline-кнопках для локальной разработки.
- **`frontend/`:**
  - `lib/api.ts`, `components/onboarding-card.tsx`, `components/telegram-mini-app.tsx`: добавлена `markSessionActive()` при входе через `/tg-app`, `redirectTo="/tg-app"` в `OnboardingCard` внутри Mini App и отображение баннера ошибки инвайта даже при `group_id === null`.

## 3. Архитектурные решения (Как?)
- **Модели данных и схемы:** в `ConfirmedHomeworkResponse` и `ConfirmedHomework` добавлено поле `status` (`"approved"` | `"pending"`).
- **Логика и безопасность:** `confirm_draft` и `cancel_draft` разрешены создателю черновика или менеджеру группы; проверка `group_id` выполняется до вызова LLM.
- **Компромиссы (Trade-offs):** при протухании или отсутствии LLM-ключа `parse_text_to_draft` автоматически откатывается на `parse_preview`.

## 4. Спецификации и требования (OpenSpec Delta)
Синхронизированы в `openspec/specs/`:
- `bot-llm-homework` — создание ДЗ в боте любым студентом группы, предпросмотр, «Переписать», «Отменить» и ролевое подтверждение;
- `llm-homework-parsing` — дополнена требованиями к `POST /homework/parse-from-text` (лимиты, rate limiting и fallback).

## 5. Выполненные задачи
- [x] Все 8 задач из `openspec/changes/bot-llm-homework-for-all/tasks.md` выполнены.

## 6. Проверка и тестирование (QA)
- **Линтеры и форматирование:** `ruff check`, `ruff format --check` (`backend`, `telegram-bot`), `eslint` (`frontend`) — чисто.
- **Статическая типизация:** `mypy .` (`backend`, `telegram-bot`), `tsc --noEmit` (`frontend`) — чисто.
- **Тесты:** `backend` (`test_llm_client`, `test_bot_endpoints_unit`, `test_homework_parse_llm` — 19 passed), `telegram-bot` (100 passed), `frontend` (`api.test.ts`, `onboarding-card.test.tsx`, `telegram-mini-app.test.tsx` — 33 passed).
