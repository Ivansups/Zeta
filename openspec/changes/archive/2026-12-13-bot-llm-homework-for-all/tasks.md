## 1. Backend: LLM Homework Draft Parsing & Role-Aware Confirmation

- [x] 1.1 Write failing unit tests in `backend/tests/test_bot_endpoints_unit.py` and `backend/tests/test_homework_parse_llm.py` covering: student draft creation via `/homework/parse-from-text`, LLM extraction with regex fallback, rate limiting, `confirm_draft` saving `status="pending"` for students vs `status="approved"` for elders, and `cancel_draft` ownership check.
- [x] 1.2 Add `status: str = "approved"` to `ConfirmedHomeworkResponse` in `backend/src/backend/homework/schemas.py` and `min_length=1, max_length=2000` to `HomeworkParseRequest.text`.
- [x] 1.3 Extract shared LLM homework parsing helper (used by both `POST /homework/parse` and `HomeworkService.parse_text_to_draft`), remove the `elder`/`helper`-only gate on `parse_text_to_draft` / `confirm_draft` / `cancel_draft` (allowing group members for their own drafts), and persist `status="pending"` for students vs `status="approved"` for managers.
- [x] 1.4 Enforce per-user rate limit on `POST /homework/parse-from-text` in `backend/src/backend/homework/router.py` and verify backend unit tests pass.

## 2. Telegram Bot: Open Access, Rich Preview, Rewrite & Cancel

- [x] 2.1 Write failing tests in `telegram-bot/tests/test_handlers_homework.py` and `telegram-bot/tests/test_client_tasks.py` covering: student role allowed to submit `ДЗ ...`, `Переписать` button label and rewrite flow, `Отменить` calling `backend_client.cancel_homework_draft`, and moderation notice when `confirmed.status == "pending"`.
- [x] 2.2 Add `status: str = "approved"` to `ConfirmedHomework` in `telegram-bot/src/telegram_bot/api_models.py` and add `cancel_homework_draft` in `telegram-bot/src/telegram_bot/client.py`.
- [x] 2.3 Update `telegram-bot/src/telegram_bot/handlers/homework.py` (allow any group member, call `cancel_homework_draft` on cancel), `keyboards/homework.py` (`✏️ Переписать`), and `formatters.py` (show moderation status in confirmation).
- [x] 2.4 Run full `backend` and `telegram-bot` lint, typecheck, and test suites.
