## ADDED Requirements

### Requirement: Homework Text Anti-Spam Validation
The system SHALL validate free-form homework text before generating a preview or creating a `HomeworkDraft` to reject spam, off-topic chatter, or malicious/abusive input.

#### Scenario: Legitimate homework text passes validation
- **WHEN** an authorized user submits valid homework text (e.g., "ДЗ подгруппа 1 матан: номера 45-50")
- **THEN** `validate_homework_text` returns `is_valid=True` and parsing proceeds

#### Scenario: Deterministic spam or empty text is rejected
- **WHEN** a user submits empty/whitespace-only text, excessive length, or obvious URL-spam
- **THEN** validation rejects the input with HTTP 400/422 and no `HomeworkDraft` is created

#### Scenario: LLM flags irrelevant or abusive text
- **WHEN** an LLM provider is configured and `validate_homework_text` classifies the text as spam or non-homework content (`is_valid=False`)
- **THEN** the endpoint rejects the request with HTTP 422 containing the validation reason and does not persist a `HomeworkDraft`
