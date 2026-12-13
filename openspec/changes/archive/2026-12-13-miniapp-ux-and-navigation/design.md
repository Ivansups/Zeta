## Context

Zeta's schedule and homework experience spans three clients: Web (`frontend/`), Telegram Mini App (`frontend/src/app/tg-app/`), and Mobile (`mobile/`). Currently:
- **Day navigation**: `ScheduleDashboard` and `TelegramMiniApp` are locked to the current 7-day week (`WEEK_DAYS` / `buildMiniAppDays(new Date())`), and `mobile/ScheduleScreen.tsx` uses a hardcoded 5-day October array (`DAYS`).
- **Mini App (`/tg-app`)**: `TelegramMiniApp` only passes `lesson` and `onViewHomework` to `LessonCard`, omitting homework creation/editing/moderation, schedule pair editing, parity/subgroup filters, and onboarding (`OnboardingCard`), and uses non-existent CSS classes (`tg-empty-state`, `cards-stack` instead of `.tg-empty`, `.tg-lessons`).
- **Auth success screen**: `frontend/src/app/login/page.tsx` (`state === "confirmed"`) renders a confirmation card inside `.login-surface`, but its vertical rhythm, icon/text alignment, and action button layout need visual cleanup and proper centering. No new auth success screen integration is needed in Mobile.
- **Loading skeletons**: `TelegramMiniApp` and `mobile` (`ScheduleScreen`, `HomeworkScreen`) have no skeleton placeholders (using spinners or flashing empty states), and Web `ScheduleSkeleton` uses smaller dimensions (`76px` time column, `18px 20px` padding, missing toolbar/week-strip/upcoming-panel) than actual `.lesson-card` content (`88px` time column, `18px 22px` padding).

## Goals / Non-Goals

**Goals:**
- Enable seamless day-by-day and week-by-week navigation across week boundaries in Web, Telegram Mini App, and Mobile, keeping dates, week parity, and fetched schedule/homework data in sync.
- Make Telegram Mini App (`/tg-app`) functionally interactive for students (view/add/edit/complete personal homework, filter by parity/subgroup, onboard into a group) and group managers (edit schedule pairs, moderate/manage shared homework), while fixing its CSS classes.
- Fix the layout, vertical spacing, and element alignment of the existing Web authentication success screen (`frontend/src/app/login/page.tsx` `state === "confirmed"` and `.login-surface` / `.login-icon.success` / `.login-button` in `globals.css`).
- Ensure loading skeletons in Telegram Mini App, Mobile, and Web match the physical dimensions and layout of the loaded content to eliminate layout shift.

**Non-Goals:**
- Integrating an auth success screen into Mobile `LoginScreen` or other flows (only fix the existing Web auth success screen layout).
- LLM integration (being implemented in a separate branch).
- Backend API or database schema changes (all required endpoints already exist).
- Full desktop-style sidebar/admin panel inside Telegram Mini App (keep Mini App mobile-first and focused on schedule, homework, filters, and onboarding).

## Decisions

### 1. Shared Week-Offset State for Cross-Week Day Navigation
- **Decision**: Represent the active date/week via a `weekOffset: number` (default `0` for current week) + selected `DayOfWeek` (or a `Date` anchored to the Monday of the displayed week) in `ScheduleDashboard`, `TelegramMiniApp`, and `mobile/ScheduleScreen`.
- **Rationale**: `api.getWeekSchedule` and `api.getHomeworks` already support week/date parameters or parity-based schedule fetching. Stepping past Sunday (`+1`) increments `weekOffset` and selects Monday; stepping before Monday (`-1`) decrements `weekOffset` and selects Sunday. A "Today" / "Current week" quick-reset action lets users jump back easily.
- **Alternatives considered**: Infinite horizontal virtualized calendar — rejected as over-engineered (YAGNI) for weekly academic schedules.

### 2. Reuse Existing Web Modals & Role Checks in `TelegramMiniApp`
- **Decision**: Reuse `HomeworkEditor`, `HomeworkView`, `SchedulePairEditor`, `HomeworkModerationModal`, and `OnboardingCard` (already in `frontend/src/components/`) inside `TelegramMiniApp`, gated by the same `canManage` / role helpers used in `ScheduleDashboard`.
- **Rationale**: Avoids duplicating form validation, API calls, and permission logic. Adding compact parity (`all` / `numerator` / `denominator`) and subgroup pills in the Mini App header/toolbar keeps the UI native to Telegram's viewport.
- **Alternatives considered**: Redirecting Mini App users to full Web pages (`/homework`, `/settings`) — rejected because Mini App users expect in-place actions without losing Telegram WebApp context.

### 3. Web Auth Success Screen Layout Polish
- **Decision**: Keep the existing `state === "confirmed"` flow in `frontend/src/app/login/page.tsx` intact (no new integrations) and fix its layout in `globals.css` / `login/page.tsx` using a centered flex-column container inside `.login-surface` with consistent gaps, balanced icon/eyebrow/heading/copy alignment, and properly centered `.login-button` sizing on both desktop and mobile viewports.
- **Rationale**: The current `.login-surface` mixes block margins, `inline-grid`, and `width: 100%` button spacing, causing uneven vertical rhythm and alignment.
- **Alternatives considered**: Rewriting the login flow or adding a separate route — rejected as unnecessary; CSS/markup layout cleanup solves the issue directly.

### 4. Dimension-Matched Skeletons
- **Decision**:
  - In `TelegramMiniApp` (`globals.css`): render 3 `.tg-skeleton-lesson` cards during `status === "authenticating"` or `loadingLessons` whose height, padding, border-radius, and two-column/header structure match `.tg-lesson` / `.lesson-card`.
  - In `mobile` (`ScheduleScreen`, `HomeworkScreen`): add a reusable `SkeletonBox` / `ScheduleSkeleton` / `HomeworkSkeleton` matching the exact card padding, gap, and row heights of `LessonCard` and homework cards.
  - In Web (`skeleton.tsx` & `globals.css`): align `.skeleton-lesson-card` (`88px minmax(0, 1fr)` desktop, `72px` mobile, matching `.lesson-time` and `.lesson-main` padding) and include toolbar/week-strip placeholders in `ScheduleSkeleton` so page height matches loaded state.
- **Rationale**: Eliminates the visual "pop/expand" when real data replaces skeletons.

## Risks / Trade-offs

- **[Risk] Mini App viewport height with modals** → Ensure `HomeworkEditor`, `SchedulePairEditor`, and `HomeworkModerationModal` use responsive max-height and scroll inside `.tg-app` so Telegram's WebView header/bottom bar doesn't clip submit buttons.
- **[Risk] Auto-redirect timer in Mobile `LoginScreen` firing after unmount** → Clean up `setTimeout` in `useEffect` / unmount handler and guard against double-calling `onLoginSuccess`.
- **[Risk] Week parity calculation across year boundaries** → Compute Monday-anchored week dates consistently using a pure helper function and unit-test week transitions (including Mon→Prev Sun and Sun→Next Mon).
