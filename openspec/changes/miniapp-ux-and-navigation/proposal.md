## Why

Several UX and functional gaps currently degrade the daily experience across Web, Telegram Mini App (`/tg-app`), and Mobile: users cannot navigate beyond the current week's days, the Telegram Mini App is strictly read-only with broken empty/list styling, mobile login skips any success confirmation, and loading skeletons are either missing or much smaller than the actual content (causing noticeable layout jumps). Addressing these together brings the Mini App and Mobile clients up to parity with the core schedule and homework workflows.

## What Changes

- **Cross-week day navigation**: Allow users to step forward and backward across week boundaries (previous/next days and weeks, with accurate dates and week parity) in Web (`ScheduleDashboard`), Telegram Mini App (`TelegramMiniApp`), and Mobile (`ScheduleScreen`, replacing the hardcoded 5-day October array with real 7-day week navigation).
- **Auth success screen layout**: Fix layout, spacing, and alignment issues on the existing Web authentication success screen (`frontend/src/app/login/page.tsx`, `state === "confirmed"` and `.login-surface` styles in `globals.css`), without integrating a new success screen into Mobile or other flows.
- **Interactive Telegram Mini App**: Upgrade `/tg-app` (`TelegramMiniApp`) from read-only to interactive—supporting homework creation, editing, personal tasks, and moderation (based on role/permissions), schedule pair editing for group managers, week parity and subgroup filters, onboarding when the user has no `group_id`, and fixing CSS class mismatches (`tg-empty-state` → `tg-empty`, `cards-stack` → `tg-lessons`).
- **Proportionally sized loading skeletons**: Add loading skeletons to Telegram Mini App and Mobile (`ScheduleScreen`, `HomeworkScreen`) and align Web `ScheduleSkeleton` dimensions so skeleton cards match the real rendered card heights, padding, and column structure without layout shift.

> **Out of Scope**: LLM integration is intentionally excluded from this change as it is being developed in a separate branch.

## Capabilities

### New Capabilities
- `multi-week-day-navigation`: Day-by-day and week-by-week schedule navigation beyond a single fixed week across Web, Telegram Mini App, and Mobile.
- `auth-success-feedback`: Clean, aligned layout and visual polish for the existing Web authentication success screen.
- `telegram-miniapp-actions`: Interactive schedule, homework, filtering, and onboarding workflows inside the Telegram Mini App (`/tg-app`).
- `loading-skeleton-sizing`: Loading skeletons sized to match actual content card dimensions in Telegram Mini App, Mobile, and Web.

### Modified Capabilities
<!-- None; no existing specs in openspec/specs/ are modified. -->

## Impact

- **`frontend/`**:
  - `src/components/schedule-dashboard.tsx` (cross-week day navigation)
  - `src/components/telegram-mini-app.tsx` (interactive homework/pair actions, filters, onboarding, cross-week navigation, loading skeleton, CSS class fixes)
  - `src/components/ui/skeleton.tsx` & `src/app/globals.css` (skeleton dimensions matching `.lesson-card` / `.tg-lesson`)
- **`mobile/`**:
  - `src/components/ScheduleScreen.tsx` (dynamic 7-day & cross-week navigation, loading skeleton)
  - `src/components/HomeworkScreen.tsx` (loading skeleton matching homework card layout)
- **APIs**: Uses existing backend endpoints (`getWeekSchedule`, `getHomeworks`, homework/pair CRUD, auth endpoints); no backend schema or endpoint changes required.
