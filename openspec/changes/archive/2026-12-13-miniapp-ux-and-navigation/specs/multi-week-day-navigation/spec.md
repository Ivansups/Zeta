## ADDED Requirements

### Requirement: Cross-week day navigation
The system SHALL allow users in Web (`ScheduleDashboard`), Telegram Mini App (`TelegramMiniApp`), and Mobile (`ScheduleScreen`) to navigate forward and backward across week boundaries day-by-day and week-by-week, displaying accurate calendar dates and week parity for the selected week.

#### Scenario: Stepping forward past Sunday into next week
- **WHEN** the user is viewing Sunday of the current week and taps the "Next day" control (or swipes left in Mini App)
- **THEN** the view advances to Monday of the following week, updates the 7-day strip dates and week parity indicator, and loads schedule/homework data for that week

#### Scenario: Stepping backward before Monday into previous week
- **WHEN** the user is viewing Monday of the current week and taps the "Previous day" control (or swipes right in Mini App)
- **THEN** the view moves to Sunday of the previous week, updates the 7-day strip dates and week parity indicator, and loads schedule/homework data for that week

#### Scenario: Mobile displays real 7-day calendar weeks
- **WHEN** a user opens `ScheduleScreen` in Mobile
- **THEN** the day strip displays all 7 days (Monday through Sunday) with real computed calendar dates for the active week instead of hardcoded October dates, and provides controls to move between days and weeks

#### Scenario: Returning to today
- **WHEN** the user has navigated away from the current day or week and triggers the "Today" control
- **THEN** the view resets to the current week and selects today's day
