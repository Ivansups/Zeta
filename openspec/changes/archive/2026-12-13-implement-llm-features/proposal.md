## Why

Zeta's AI features currently rely on regex heuristics for homework text parsing (`S-09`, `S-11`), lack anti-spam validation (`S-13`), omit schedule context in student Q&A (`S-10`), only support OpenAI-compatible endpoints (no GigaChat adapter), and have no server-side rate limiting or audit logging. Implementing the full LLM layer fulfills `docs/Task.md` §7.1 and §8 while keeping PII out of LLM prompts and preserving regex/heuristic fallbacks when no provider key is configured.

## What Changes

- Add multi-provider LLM client support in `backend/src/backend/llm/client.py` for OpenAI-compatible endpoints (including OpenRouter) and GigaChat (`langchain-gigachat`), selectable via configuration.
- Add LLM-based anti-spam validation (`validate_homework_text`) before homework preview or draft creation (`S-13`).
- Replace regex-only homework parsing in `HomeworkService.parse_preview` and `parse_text_to_draft` with structured LLM extraction (`HomeworkDraftExtraction`) scoped strictly to the sender's group schedule (`pair_id`, `subgroup`, `description`, `subject`, `deadline`), keeping `text_parser.py` as a fallback (`S-09`, `S-11`).
- Enrich `POST /llm/ask` context with the student's group/subgroup `SchedulePair` entries in addition to approved non-personal homework (`S-10`).
- Add per-user server-side rate limiting, usage logging, and `audit_log` recording for LLM endpoints.

## Capabilities

### New Capabilities
- `llm-provider-adapter`: Configurable LangChain client supporting OpenRouter/OpenAI-compatible APIs and GigaChat.
- `llm-homework-parsing`: Structured LLM homework extraction with `pair_id` matching against the sender's group schedule and regex fallback.
- `llm-antispam-validation`: Anti-spam and relevance validation of free-form homework text before draft creation or preview.
- `llm-student-qa-schedule`: Schedule-aware student Q&A context in `POST /llm/ask`.
- `llm-rate-limit-audit`: Per-user rate limiting, token/request usage logging, and `audit_log` integration for LLM endpoints.
- `web-homework-ai-ux`: Single `+ Добавить ДЗ` entry point in the schedule header and an inline AI button next to the homework input field to formulate/parse homework via LLM.

### Modified Capabilities
<!-- No existing specs in openspec/specs/ are modified at the spec requirement level. -->

## Impact

- **Backend LLM module** (`backend/src/backend/llm/`): `client.py`, `prompts.py`, `router.py`, plus new validation/rate-limit/schema helpers.
- **Backend Homework module** (`backend/src/backend/homework/`): `service.py`, `router.py`, `schemas.py`, `models.py` (optional `pair_id` on `homework_drafts` via Alembic migration).
- **Backend Config & Dependencies**: `backend/src/backend/config.py`, `backend/pyproject.toml` (`langchain-gigachat`).
- `frontend/` (`schedule-dashboard.tsx`, `homework-editor.tsx`) UX cleanup: remove duplicate header button and place an inline AI formulate button next to the homework input field.
- **Tests**: New and updated `pytest` unit and API tests in `backend/tests/` with mocked LLM clients, plus Jest/RTL tests in `frontend/src/components/`.
