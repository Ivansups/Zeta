## ADDED Requirements

### Requirement: Group-Scoped LLM Homework Parsing
`HomeworkService.parse_preview` and `HomeworkService.parse_text_to_draft` SHALL use `LangChainLLMClient` with structured output (`HomeworkDraftExtraction`) to extract `{pair_id, subgroup, description, subject, deadline}` using exclusively the sender's group `SchedulePair` records as context.

#### Scenario: Successful LLM extraction with matched pair_id
- **WHEN** an authorized user submits free-form homework text and LLM credentials are configured
- **THEN** the backend queries `SchedulePair` rows only for the user's `group_id` (excluding PII), invokes `complete_structured`, validates that any returned `pair_id` belongs to that group's schedule, and returns `HomeworkParsePreview` / `HomeworkDraftResponse` with `pair_id`

#### Scenario: Hallucinated pair_id is discarded
- **WHEN** the LLM returns a `pair_id` that does not exist in the sender's group schedule
- **THEN** the backend sets `pair_id` to `None` rather than associating another group's pair

#### Scenario: Fallback to regex parser when LLM is unavailable
- **WHEN** LLM credentials are not configured or the LLM call raises an exception
- **THEN** `HomeworkService` falls back to `text_parser.py` regex extraction and returns a valid `HomeworkParsePreview` / `HomeworkDraftResponse` with `pair_id=None`
