## ADDED Requirements

### Requirement: Proportionally sized loading skeletons
Loading skeletons in Telegram Mini App, Mobile, and Web SHALL match the approximate height, column structure, and padding of the actual rendered content cards so content does not jump or expand abruptly when loading completes.

#### Scenario: Telegram Mini App displays lesson skeletons while loading
- **WHEN** `/tg-app` is authenticating or fetching schedule/homework data (`loadingLessons`)
- **THEN** it renders lesson skeleton cards whose dimensions and spacing match `.tg-lesson` / `.lesson-card` instead of flashing an empty state or showing only a small spinner

#### Scenario: Mobile displays proportionally sized skeletons
- **WHEN** Mobile `ScheduleScreen` or `HomeworkScreen` is loading data
- **THEN** it renders skeleton cards matching the height, padding, and row structure of real lesson and homework cards

#### Scenario: Web ScheduleSkeleton matches LessonCard layout
- **WHEN** Web `SkeletonPage` renders `ScheduleSkeleton`
- **THEN** the skeleton includes toolbar/week-strip placeholders and lesson skeleton cards whose column widths (`88px` desktop / `72px` mobile) and padding match `.lesson-card`
