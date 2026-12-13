## Why

Currently, creating homework via the Telegram bot (`ДЗ ...`) is restricted to `elder` and `helper` roles, and relies on a basic regex heuristic (`parse_text_to_draft`) that often misses subjects, dates, or messy phrasing. Allowing any registered student in a group to submit homework via the bot—powered by deep LLM extraction with a clear preview card, edit ("переписать") and cancel ("отменить") controls—makes homework capture effortless while keeping role-safe group semantics (personal/proposed vs. group-approved).

## What Changes

- **Open Bot Homework Creation to All Students (`telegram-bot` + `backend`)**:
  - Remove the `elder`/`helper`-only gate in `telegram-bot/src/telegram_bot/handlers/homework.py` and in `HomeworkService.parse_text_to_draft` / `confirm_draft` / `cancel_draft` so any registered user with a `group_id` can create, edit, cancel, and confirm their own drafts.
  - When a regular `student` confirms a draft, save it according to existing Zeta homework rules (`is_personal=False, status="pending"` as a group proposal for elder moderation, or `is_personal=True`? Let's make `status="pending"` for students so elders can approve it into the group board, while `elder`/`helper`/`admin` save directly as `status="approved"` — matching Zeta's crowdsourcing model in `HomeworkService.create_homework`!).
- **LLM-Powered Deep Draft Extraction (`POST /homework/parse-from-text`)**:
  - Upgrade `parse_text_to_draft` to use `LangChainLLMClient.complete_structured` (`HomeworkLLMParsed` + `build_homework_parse_prompt`) with the user's group `SchedulePair` subjects, extracting `subject`, `description` (cleaned & Markdown-formatted), `deadline`, and `subgroup`, with regex fallback if LLM is unconfigured or fails.
  - Add per-user rate limiting and input length bounds (`1..2000` chars) on `/homework/parse-from-text`.
- **Rich Bot Draft Preview Card & Edit/Cancel Flow**:
  - Show a clear preview card (`format_draft_card`) displaying the LLM-detected subject, cleaned description, deadline, and subgroup, plus whether it will be published immediately (`elder`/`helper`) or sent for moderation (`student`).
  - Keep inline **Подтвердить**, **Переписать** (re-parse new text via LLM into a fresh/updated preview), and **Отменить** (call `POST /homework/cancel-draft` and clear FSM state).

## Capabilities

### New Capabilities
- `bot-llm-homework`: LLM-powered homework draft parsing, preview, rewrite, cancel, and role-aware confirmation for all group members in the Telegram bot.

### Modified Capabilities
- `llm-homework-parsing`: Extend LLM homework parsing to `/homework/parse-from-text` for all authenticated/registered group users with rate limiting.

## Impact

- **Backend (`backend/`)**: `src/backend/homework/router.py`, `src/backend/homework/service.py`, `src/backend/homework/schemas.py`, `tests/test_bot_endpoints_unit.py`, `tests/test_homework_parse_llm.py`.
- **Telegram Bot (`telegram-bot/`)**: `src/telegram_bot/handlers/homework.py`, `src/telegram_bot/formatters.py`, `src/telegram_bot/keyboards/homework.py`, `src/telegram_bot/client.py`, `tests/test_handlers_homework.py`.
