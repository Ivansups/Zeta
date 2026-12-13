## 1. Cross-Week Day Navigation

- [x] 1.1 Add unit tests for Monday-anchored week/day offset helpers (stepping forward past Sunday, stepping backward before Monday, computing 7-day dates and parity, resetting to today)
- [x] 1.2 Implement shared week-offset date helper in `frontend/` and wire cross-week day/week navigation controls into `ScheduleDashboard` (`frontend/src/components/schedule-dashboard.tsx`)
- [x] 1.3 Update `TelegramMiniApp` (`frontend/src/components/telegram-mini-app.tsx`) so `moveDay` and horizontal swipe cross week boundaries instead of clamping to `[0, 6]`, updating dates and reloading schedule data
- [x] 1.4 Replace hardcoded 5-day October `DAYS` in `mobile/src/components/ScheduleScreen.tsx` with dynamic 7-day week state, prev/next day and week controls, and add Jest + RNTL tests

## 2. Web Auth Success Screen Layout

- [x] 2.1 Add/update Jest + RTL test for `LoginForm` (`frontend/src/app/login/page.tsx`) verifying the `"confirmed"` state structure and classes
- [x] 2.2 Fix layout, vertical spacing, and alignment of the `"confirmed"` success screen in `frontend/src/app/login/page.tsx` and `frontend/src/app/globals.css` (`.login-surface`, `.login-icon.success`, `.login-copy`, `.login-button`) for desktop and narrow mobile viewports

## 3. Interactive Telegram Mini App

- [x] 3.1 Add failing Jest + RTL tests for `TelegramMiniApp` covering: homework add/edit/view, manager pair edit & homework moderation, parity/subgroup filters, onboarding when `group_id` is missing, and `.tg-empty`/`.tg-lessons` classes
- [x] 3.2 Fix CSS class mismatches in `frontend/src/components/telegram-mini-app.tsx` (`tg-empty-state` → `tg-empty`, `cards-stack` → `tg-lessons`) and ensure modal containers fit Telegram WebView viewport
- [x] 3.3 Wire `OnboardingCard`, parity & subgroup filter controls, `HomeworkEditor`, `SchedulePairEditor`, and `HomeworkModerationModal` into `TelegramMiniApp` with role/permission gating (`canManage`)

## 4. Proportionally Sized Loading Skeletons

- [x] 4.1 Add failing tests for loading skeleton rendering in `TelegramMiniApp` (during `authenticating` / `loadingLessons`) and `mobile` (`ScheduleScreen`, `HomeworkScreen`)
- [x] 4.2 Add `.tg-skeleton-lesson` styles and skeleton cards in `TelegramMiniApp` (`frontend/src/components/telegram-mini-app.tsx` and `frontend/src/app/globals.css`) matching `.tg-lesson` / `.lesson-card` height and layout
- [x] 4.3 Add reusable skeleton components in `mobile/src/components/` and render them in `ScheduleScreen` and `HomeworkScreen` with dimensions matching actual lesson/homework cards
- [x] 4.4 Align `ScheduleSkeleton` in `frontend/src/components/ui/skeleton.tsx` and `frontend/src/app/globals.css` (`88px` desktop / `72px` mobile time column, matching padding, toolbar/week-strip placeholders)

## 5. Verification

- [x] 5.1 Run full `frontend/` checks (`pnpm lint && pnpm typecheck && pnpm test`) and fix any issues
- [x] 5.2 Run full `mobile/` checks (`pnpm lint && pnpm typecheck && pnpm test`) and fix any issues
