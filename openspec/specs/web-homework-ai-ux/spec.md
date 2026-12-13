## ADDED Requirements

### Requirement: Single Homework Creation Entry Point in Schedule Header
The schedule dashboard header SHALL provide a single `+ Добавить ДЗ` button for opening `HomeworkEditor` and SHALL NOT render a separate duplicate `Zeta AI` header button.

#### Scenario: Privileged user views schedule header
- **WHEN** an elder, helper, or admin views the schedule dashboard header
- **THEN** only `+ Пара` and `+ Добавить ДЗ` action buttons are shown for creating schedule pairs and homework

### Requirement: Inline AI Formulate Button Next to Homework Input
`HomeworkEditor` SHALL provide an inline AI action button next to the homework input field that sends the entered text to `POST /homework/parse` and populates the structured homework fields (`subject`, `description`, `subgroup`, `deadline`, `pair_id`) for user review before saving.

#### Scenario: User formulates homework text with inline AI button
- **WHEN** the user enters free-form homework text in `HomeworkEditor` and clicks the inline AI formulate button
- **THEN** the editor calls `POST /homework/parse` and fills the homework form fields with the parsed result without immediately saving to the database

#### Scenario: Anti-spam or parse error is surfaced inline
- **WHEN** `POST /homework/parse` returns an error (e.g., anti-spam rejection or rate limit)
- **THEN** `HomeworkEditor` displays the error message inline and preserves the user's entered text
