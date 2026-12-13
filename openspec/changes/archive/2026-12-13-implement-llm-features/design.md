## Context

Zeta's backend already provides:
- `LangChainLLMClient` (`backend/src/backend/llm/client.py`) wrapping `ChatOpenAI` with `complete_structured()` and `ainvoke_text()`.
- `POST /llm/ask` (`backend/src/backend/llm/router.py`) for student Q&A, currently passing only up to 10 approved non-personal `Homework` items.
- `HomeworkService.parse_preview` and `parse_text_to_draft` (`backend/src/backend/homework/service.py`), currently powered solely by regexes in `backend/src/backend/homework/parsers/text_parser.py`.
- `SchedulePair` (`backend/src/backend/schedule/db_models.py`) storing group schedules, and `AuditLog` (`backend/src/backend/auth/models.py`) for security/audit events.

Per `docs/Task.md` §7.1 and §8, LLM integration must support GigaChat or OpenRouter (free tiers), restrict homework-parsing context strictly to the sender's group schedule, validate homework text against spam/abuse before saving, and never send user PII to LLM providers.

## Goals / Non-Goals

**Goals:**
- Support both OpenAI-compatible (OpenRouter, OpenAI) and GigaChat providers behind `LangChainLLMClient`.
- Perform anti-spam validation (`S-13`) before previewing or persisting homework drafts.
- Extract `{pair_id, subgroup, description, subject, deadline}` via LLM structured output using only the sender's group schedule (`S-09`, `S-11`), with `text_parser.py` as fallback when LLM is unconfigured or fails.
- Include the student's group/subgroup schedule in `POST /llm/ask` (`S-10`).
- Enforce per-user server-side rate limiting, log usage metrics, and record relevant events in `audit_log`.

**Non-Goals:**
- Adding AI features to the mobile app (`mobile/`).
- Streaming LLM responses or implementing semantic/response caching.
- Modifying Telegram bot or frontend UI flows (existing `/homework/parse`, `/homework/parse-from-text`, and `/llm/ask` contracts remain backward-compatible, adding optional `pair_id`).

## Decisions

1. **Provider Selection via `Settings.llm_provider` (`openai_compatible` | `gigachat`):**
   - *Rationale:* OpenRouter works through `ChatOpenAI(base_url=...)`, whereas GigaChat requires `langchain_gigachat.GigaChat`. Using an explicit `llm_provider` enum/literal keeps configuration unambiguous.
   - *Structured output compatibility:* `ChatOpenAI` supports `method="json_schema", strict=True`; GigaChat or some OpenRouter free models may not. `complete_structured` will try the provider-appropriate structured output mode (or fall back to default `with_structured_output(schema)` when `strict=True` is unsupported by the provider).
   - *Alternative considered:* Using raw HTTP clients per provider; rejected because LangChain is mandated by `docs/Task.md` §10 and already integrated.

2. **Two-Stage Homework Parsing (Anti-Spam -> Structured Extraction -> Regex Fallback):**
   - *Rationale:* Running `validate_homework_text()` first prevents spam/prompt-injection payloads from reaching draft creation. Deterministic pre-checks (empty/length/URL-heavy spam) run even without an LLM key; when an LLM key is configured, a structured `HomeworkSpamCheckResult` check runs.
   - *Schedule scoping:* Query `SchedulePair` filtered strictly by `group_id` (no user names, telegram IDs, or emails in prompts). Match extracted `pair_id` against the queried `SchedulePair` IDs to prevent hallucinated UUIDs.
   - *Fallback:* If no LLM key is configured or the LLM call fails, `HomeworkService` falls back to `text_parser.py` regexes (`pair_id=None`).

3. **Persisting `pair_id` on `HomeworkDraft`:**
   - *Rationale:* `HomeworkDraft` (`homework_drafts`) currently lacks `pair_id`. Adding a nullable `pair_id` (`UUID`, `ForeignKey("schedule_pairs.id", ondelete="SET NULL")`) via Alembic migration preserves the matched schedule pair through the bot's confirm flow (`S-09`), while keeping `pair_id` optional in `HomeworkParsePreview` and `HomeworkDraftResponse` for backward compatibility.

4. **In-Memory Sliding-Window Rate Limiter + `AuditLog`:**
   - *Rationale:* The backend runs as a single FastAPI service without Redis. A thread/async-safe per-user sliding-window limiter (`llm_rate_limit_requests` per `llm_rate_limit_window_seconds`) protects `/llm/ask`, `/homework/parse`, and `/homework/parse-from-text` without adding new infrastructure.
   - *Audit & Usage:* Log provider, model, latency, and token usage (from LangChain `response_metadata`) via structured Python logging; write `AuditLog` entries for spam rejections and rate-limit violations without storing PII.

5. **Web Homework AI UX (Single Header Entry + Inline Formulate Button):**
   - *Rationale:* `schedule-dashboard.tsx` currently renders both `Zeta AI` and `+ Добавить ДЗ` in the header, both opening `HomeworkEditor`. Removing the duplicate `Zeta AI` header button eliminates redundancy. Inside `HomeworkEditor`, placing an inline AI button next to the homework text/description input lets the user formulate/parse free-form text via `POST /homework/parse` and review/edit the populated fields (`subject`, `description`, `subgroup`, `deadline`, `pair_id`) in place before saving.

## Risks / Trade-offs

- **[Free-tier LLM latency / availability]** → Set bounded timeouts (`llm_timeout`), retry up to `MAX_ATTEMPTS`, and fall back to `text_parser.py` (for parsing) or heuristic summary (for `/llm/ask`) so core flows never break.
- **[Prompt injection in student text]** → Wrap user text clearly in prompts, enforce Pydantic schema validation on outputs, and validate returned `pair_id` against the group's actual `SchedulePair` IDs.
- **[In-memory rate limiter resets on restart]** → Acceptable for single-instance deployment; interface can be swapped for Redis later if horizontally scaled.

## Migration Plan

1. Add `pair_id` nullable column (with FK to `schedule_pairs.id`, `ON DELETE SET NULL`) to `homework_drafts` via a single Alembic migration.
2. Deploy with existing env vars (`LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`); `llm_provider` defaults to `"openai_compatible"`, preserving current behavior until `LLM_PROVIDER=gigachat` or OpenRouter settings are configured.
