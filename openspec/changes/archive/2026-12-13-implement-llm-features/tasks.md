## 1. Multi-Provider LLM Adapter

- [x] 1.1 Add `langchain-gigachat` to `backend/pyproject.toml` and add `llm_provider`, `gigachat_credentials`, `gigachat_scope`, and `gigachat_verify_ssl_certs` to `Settings` in `backend/src/backend/config.py`.
- [x] 1.2 Write failing unit tests in `backend/tests/test_llm_client.py` covering `openai_compatible` (OpenRouter/OpenAI), `gigachat` initialization, missing credentials error, and `complete_structured` compatibility fallback.
- [x] 1.3 Update `LangChainLLMClient` in `backend/src/backend/llm/client.py` to support both providers and make tests pass.

## 2. Anti-Spam Validation (`S-13`)

- [x] 2.1 Write failing unit tests in `backend/tests/test_llm_validation.py` covering deterministic spam/empty-text rejection, LLM `HomeworkSpamCheckResult(is_valid=False)` rejection, and graceful pass-through when unconfigured.
- [x] 2.2 Add `HomeworkSpamCheckResult` schema, `build_homework_spam_check_prompt` in `backend/src/backend/llm/prompts.py`, and `validate_homework_text` in `backend/src/backend/llm/validation.py`.
- [x] 2.3 Integrate `validate_homework_text` into `HomeworkService.parse_preview` and `HomeworkService.parse_text_to_draft` with API tests verifying HTTP 400/422 and no draft persisted on spam.

## 3. Group-Scoped LLM Homework Parsing (`S-09`, `S-11`)

- [x] 3.1 Add nullable `pair_id` (`UUID`, FK to `schedule_pairs.id`, `ON DELETE SET NULL`) to `HomeworkDraft` in `backend/src/backend/homework/models.py`, `HomeworkParsePreview`, and `HomeworkDraftResponse` in `backend/src/backend/homework/schemas.py`, plus an Alembic migration.
- [x] 3.2 Write failing unit and API tests in `backend/tests/test_homework_llm_parse.py` for LLM `HomeworkDraftExtraction` with group-only `SchedulePair` context, discarding hallucinated `pair_id`, and falling back to `text_parser.py` when unconfigured or on error.
- [x] 3.3 Implement `HomeworkDraftExtraction`, `build_homework_parse_prompt`, and async LLM parsing + regex fallback in `HomeworkService.parse_preview` and `parse_text_to_draft`, updating `backend/src/backend/homework/router.py` (`await service.parse_preview(...)`).

## 4. Schedule-Enriched Student Q&A (`S-10`)

- [x] 4.1 Write failing tests in `backend/tests/test_llm_ask.py` verifying `POST /llm/ask` includes `SchedulePair` context for `user.group_id` (and `user.subgroup` filter) without user PII.
- [x] 4.2 Update `POST /llm/ask` in `backend/src/backend/llm/router.py` and `build_student_qa_prompt` in `backend/src/backend/llm/prompts.py` to pass schedule context alongside approved homework.

## 5. Rate Limiting, Usage Logging & Audit

- [x] 5.1 Write failing tests in `backend/tests/test_llm_rate_limit_audit.py` for per-user rate limit enforcement (`429`) on `/llm/ask`, `/homework/parse`, and `/homework/parse-from-text`, and `AuditLog` entries on spam/rate-limit rejections.
- [x] 5.2 Implement sliding-window rate limiter, usage logging, and `AuditLog` persistence for LLM endpoints in `backend/src/backend/llm/` and wire it into the routers.

## 6. Web Homework AI UX (`S-11`)

- [x] 6.1 Update failing Jest/RTL tests in `frontend/src/components/schedule-dashboard.test.tsx` and `frontend/src/components/homework-editor.test.tsx` (if present) to expect a single `+ Добавить ДЗ` button in the header and an inline AI formulate button next to the homework input field in `HomeworkEditor`.
- [x] 6.2 Remove the duplicate `Zeta AI` button from `frontend/src/components/schedule-dashboard.tsx` and add the inline AI formulate button next to the homework input field in `frontend/src/components/homework-editor.tsx` wired to `POST /homework/parse`.

## 7. Final Verification

- [x] 7.1 Run full `backend/` checks: `uv run ruff check . && uv run ruff format --check . && uv run mypy . && uv run pytest`.
- [x] 7.2 Run full `frontend/` checks: `pnpm lint && pnpm typecheck && pnpm test`.
