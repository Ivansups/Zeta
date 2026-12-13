## ADDED Requirements

### Requirement: Per-User LLM Rate Limiting
The backend SHALL enforce a configurable per-user rate limit on LLM-backed endpoints (`POST /llm/ask`, `POST /homework/parse`, `POST /homework/parse-from-text`).

#### Scenario: Request within rate limit succeeds
- **WHEN** a user makes fewer requests than `llm_rate_limit_requests` within `llm_rate_limit_window_seconds`
- **THEN** the request is processed normally

#### Scenario: Request exceeding rate limit is rejected
- **WHEN** a user exceeds `llm_rate_limit_requests` within `llm_rate_limit_window_seconds`
- **THEN** the backend returns HTTP 429 (`Too Many Requests`) without invoking the LLM

### Requirement: LLM Usage Logging and Security Audit
The backend SHALL log LLM invocation metadata (provider, model, token usage when available, status) and record spam/rate-limit rejections in `audit_log` without storing user PII.

#### Scenario: Spam rejection or rate-limit hit is audited
- **WHEN** a request is rejected by anti-spam validation or rate limiting
- **THEN** an `AuditLog` entry is persisted with the event action, user ID (if known), and non-PII metadata
