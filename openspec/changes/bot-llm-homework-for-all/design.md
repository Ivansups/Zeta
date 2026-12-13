## Context

In Zeta, `POST /homework/parse` (used by Web, Mini App, and Mobile) already uses `LangChainLLMClient.complete_structured` with `HomeworkLLMParsed` and `build_homework_parse_prompt` to extract `subject`, `deadline`, `subgroup`, and clean Markdown `description` for any authenticated user. However, the Telegram bot flow (`POST /homework/parse-from-text`, `/homework/confirm-draft`, `/homework/cancel-draft`, and `handlers/homework.py`) still restricts draft creation to `elder`/`helper` and uses the legacy regex `parse_preview`.

## Goals / Non-Goals

**Goals:**
- Allow any registered Zeta user with an assigned `group_id` to create homework drafts via the Telegram bot (`ДЗ ...`).
- Use LLM (`HomeworkLLMParsed` + group `SchedulePair` subjects) in `HomeworkService.parse_text_to_draft` with automatic fallback to `parse_preview` if LLM is unconfigured or fails.
- Preserve role-safe publishing on `confirm_draft`: `elder`/`helper`/`admin` publish directly (`status="approved"`), while `student` submissions are saved as proposals (`status="pending"`) for elder moderation.
- Show a clear preview card in the bot with detected subject, description, deadline, subgroup, and publishing mode, with working **Подтвердить**, **Переписать**, and **Отменить** buttons (calling `POST /homework/cancel-draft` on cancel).

**Non-Goals:**
- Changing the database schema (reuses existing `HomeworkDraft` and `Homework.status` columns).
- Adding multi-step field-by-field interactive wizard buttons inside Telegram (single-message rewrite via **Переписать** keeps UX fast on mobile).

## Decisions

1. **Reuse `HomeworkLLMParsed` + `build_homework_parse_prompt` in `HomeworkService.parse_text_to_draft`**:
   - *Rationale:* Keeps web, mobile, and bot extraction identical, including prompt-injection `<homework_text>` delimiters and group `SchedulePair` subject matching.
   - *Alternative:* Separate bot-only prompt — rejected to avoid drift.
2. **Role-aware `confirm_draft` (`approved` vs `pending`)**:
   - *Rationale:* Matches `HomeworkService.create_homework` crowdsourcing rules: students can contribute homework without bypassing elder moderation, while elders/helpers publish immediately.
   - *Ownership check:* `confirm_draft` and `cancel_draft` allow either a privileged group manager (`_is_privileged_for_group`) OR the draft's `created_by_id == user.id`.
3. **Cancel endpoint wiring in bot**:
   - *Rationale:* Calling `backend_client.cancel_draft(user.id, draft_id)` on `draft:cancel` ensures cancelled drafts are deleted from Postgres immediately instead of waiting for TTL expiry (ignoring 404 if already expired).

## Risks / Trade-offs

- **Risk:** Students spamming `/homework/parse-from-text` could exhaust LLM quota. → **Mitigation:** Enforce `1..2000` char validation and per-user sliding-window rate limit (`20 req/min`) on `POST /homework/parse-from-text`.
- **Risk:** Telegram HTML formatting errors if LLM returns Markdown (`**`, `` ` ``) or `<`/`>` characters in preview card. → **Mitigation:** `format_draft_card` already escapes all fields with `html.escape(...)`.
