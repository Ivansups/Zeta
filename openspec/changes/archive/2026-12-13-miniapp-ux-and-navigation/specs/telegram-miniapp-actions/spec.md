## ADDED Requirements

### Requirement: Interactive homework and schedule actions in Telegram Mini App
The Telegram Mini App (`/tg-app`) SHALL support interactive homework and schedule management workflows matching the user's permissions, rather than being strictly read-only.

#### Scenario: Student adds or edits homework from a lesson or unbound section
- **WHEN** an authenticated student with a group taps "Add homework" or edits an existing homework item in `/tg-app`
- **THEN** the Mini App opens the homework editor modal, persists the change via the API, and refreshes the day's lessons and unbound homework list

#### Scenario: Manager edits a schedule pair or moderates homework
- **WHEN** an authenticated user with management permissions (`canManage`) taps edit on a lesson pair or opens homework moderation in `/tg-app`
- **THEN** the Mini App opens the pair editor or moderation modal, saves updates via the API, and refreshes the displayed schedule

#### Scenario: Filtering by week parity and subgroup
- **WHEN** a user selects a week parity (`all`, `numerator`, `denominator`) or switches subgroup in `/tg-app`
- **THEN** the Mini App filters/reloads the schedule accordingly

#### Scenario: Onboarding for users without a group
- **WHEN** an authenticated user in `/tg-app` has no `group_id` assigned
- **THEN** the Mini App renders the onboarding flow (`OnboardingCard`) so the user can join or select a group

#### Scenario: Mini App empty state and lesson list styling
- **WHEN** `/tg-app` renders lessons or an empty day state
- **THEN** it uses the defined CSS classes (`.tg-lessons` and `.tg-empty`) so layout spacing and empty-state styling render as intended
