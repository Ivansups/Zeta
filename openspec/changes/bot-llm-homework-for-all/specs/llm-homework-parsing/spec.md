## ADDED Requirements

### Requirement: Bot draft endpoint uses LLM extraction with rate limiting and regex fallback
`POST /homework/parse-from-text` SHALL validate text length (`1..2000`), enforce per-user rate limiting, and extract `{subject, description, deadline, subgroup}` via `LangChainLLMClient` using the user's group schedule subjects, falling back to `parse_preview` if LLM is unconfigured or fails.

#### Scenario: LLM extracts fields for bot draft
- **WHEN** `POST /homework/parse-from-text` is called with valid text and `LLM_API_KEY` is configured
- **THEN** the backend invokes `LangChainLLMClient.complete_structured` with `HomeworkLLMParsed` and persists the resulting `HomeworkDraft`.

#### Scenario: LLM fails or is unconfigured
- **WHEN** `LLM_API_KEY` is empty or the LLM call raises an error
- **THEN** `parse_text_to_draft` falls back to `parse_preview(text)` and persists the draft without returning a 500 error.
