## ADDED Requirements

### Requirement: Schedule-Enriched Student Q&A Context
`POST /llm/ask` SHALL include the student's group schedule (`SchedulePair` entries, filtered by the student's `subgroup` when set) alongside approved non-personal `Homework` items in the prompt context.

#### Scenario: Student asks about upcoming classes and homework
- **WHEN** a registered student with an assigned `group_id` sends a question to `POST /llm/ask`
- **THEN** the backend fetches both approved non-personal `Homework` items and `SchedulePair` entries for `user.group_id` (without sending user PII) and passes both to `build_student_qa_prompt`

#### Scenario: Student has no group assigned
- **WHEN** a student without `group_id` calls `POST /llm/ask`
- **THEN** the backend returns the prompt to configure a group without invoking the LLM
