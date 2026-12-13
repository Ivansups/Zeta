## ADDED Requirements

### Requirement: Any group member can create and preview an LLM-parsed homework draft in the bot
The system SHALL allow any registered user with an assigned group (`group_id`) to send a `ДЗ ...` message in the Telegram bot, parse it via the backend LLM service, and receive a preview card showing the extracted subject, description, deadline, and subgroup.

#### Scenario: Student submits a homework message in Telegram bot
- **WHEN** a user with role `student` and a valid `group_id` sends `ДЗ по матану: решить 1-5 к четвергу`
- **THEN** the bot calls `POST /homework/parse-from-text`, and replies with a preview card showing the extracted subject, description, deadline, subgroup, and inline buttons `Подтвердить`, `Переписать`, and `Отменить`.

#### Scenario: User without a group attempts to submit homework
- **WHEN** a user without an assigned `group_id` sends a `ДЗ ...` message
- **THEN** the bot informs the user to link their group in Zeta and does not create a draft.

### Requirement: Preview card supports rewrite and cancel actions
The bot SHALL allow the draft creator to rewrite the draft text (re-running LLM extraction into a new preview) or cancel the draft before confirmation.

#### Scenario: User rewrites the draft
- **WHEN** the user taps `Переписать` (or `Редактировать`) on the preview card and sends a corrected message
- **THEN** the bot sends the new text to `POST /homework/parse-from-text` and displays an updated preview card with fresh `Подтвердить`, `Переписать`, and `Отменить` buttons.

#### Scenario: User cancels the draft
- **WHEN** the user taps `Отменить` on the preview card
- **THEN** the bot calls `POST /homework/cancel-draft`, clears FSM state, and updates the message to confirm cancellation.

### Requirement: Role-aware draft confirmation
Confirming a draft SHALL persist it as `approved` for group managers (`elder`, `helper`, `admin`) and as `pending` (moderation proposal) for regular `student` users.

#### Scenario: Student confirms a draft
- **WHEN** a `student` taps `Подтвердить` on their own draft
- **THEN** `confirm_draft` persists the `Homework` record with `status="pending"` and `is_personal=False`, and the bot notifies the user that it was sent for moderation.

#### Scenario: Elder or helper confirms a draft
- **WHEN** an `elder` or `helper` taps `Подтвердить` on a draft in their group
- **THEN** `confirm_draft` persists the `Homework` record with `status="approved"` and `is_personal=False`.
