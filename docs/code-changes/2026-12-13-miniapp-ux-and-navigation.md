# [Изменение] Межнедельная навигация, интерактивный Mini App, экран входа и скелетоны

> **Change ID:** `miniapp-ux-and-navigation`  
> **Дата:** `2026-12-13`  
> **Итерация:** `После Итерации 4 (стабилизация перед релизом)` *(по Roadmap.md)*  
> **Затронутые пакеты:** `frontend, mobile`  
> **Связанные задачи:** `Task.md §5, §7`  
> **Архив OpenSpec:** `openspec/changes/archive/2026-12-13-miniapp-ux-and-navigation/`

---

## 1. Контекст и мотивация (Зачем?)
- **Проблема:** Web и Telegram Mini App ограничивали навигацию текущей неделей, а мобильное приложение использовало захардкоженные 5 дней октября. `TelegramMiniApp` работал только на чтение и содержал сломанные CSS-классы (`tg-empty-state`, `cards-stack`). На `/login` при подтверждённом входе смешивались отступы, а скелетоны загрузки отсутствовали в Mini App и Mobile или вызывали layout shift в Web.
- **Обоснование:** Привести ежедневные сценарии работы с расписанием и ДЗ к единому удобному виду на всех трёх клиентах (Web, Mini App, Mobile).

## 2. Что сделано (Что изменилось?)
- **`frontend/`:**
  - `schedule-dashboard.tsx` + хелпер смещения недель: межнедельная навигация с переключением недель и возвратом к сегодняшнему дню.
  - `telegram-mini-app.tsx`: интерактивные действия с ДЗ и парами расписания, фильтры чётности и подгруппы, `OnboardingCard`, межнедельная навигация и свайпы, скелетоны `.tg-skeleton-lesson`, исправленные классы `.tg-empty` и `.tg-lessons`.
  - `app/login/page.tsx` и `globals.css`: центрированный flex-макет экрана подтверждения входа (`state === "confirmed"`).
  - `components/ui/skeleton.tsx` и `globals.css`: размеры `ScheduleSkeleton` выровнены под реальный `LessonCard` (`88px` / `72px` + тулбар и полоса недели).
- **`mobile/`:**
  - `ScheduleScreen.tsx`: динамическая 7-дневная календарная неделя с реальными датами и переключением недель вместо захардкоженных дней.
  - `HomeworkScreen.tsx` и переиспользуемые компоненты скелетонов: пропорциональные скелетоны загрузки.

## 3. Архитектурные решения (Как?)
- **Модели данных и схемы:** изменения чисто клиентские, без правок БД и backend API.
- **Логика:** единая модель `weekOffset` с привязкой к понедельнику отображаемой недели; переиспользование `HomeworkEditor`, `HomeworkView`, `SchedulePairEditor`, `HomeworkModerationModal` и `OnboardingCard` в `TelegramMiniApp`.
- **Компромиссы (Trade-offs):** отказ от бесконечного виртуализированного календаря в пользу простого `weekOffset`; адаптация модалок под высоту Telegram WebView через `max-height` и внутренний скролл.

## 4. Спецификации и требования (OpenSpec Delta)
Синхронизированы в `openspec/specs/`:
- `multi-week-day-navigation` — навигация по дням и неделям за пределы одной недели;
- `auth-success-feedback` — выровненный экран подтверждения входа в Web;
- `telegram-miniapp-actions` — интерактивные действия с ДЗ/расписанием и онбординг в `/tg-app`;
- `loading-skeleton-sizing` — пропорциональные скелетоны загрузки без layout shift.

## 5. Выполненные задачи
- [x] Все 15 задач из `openspec/changes/miniapp-ux-and-navigation/tasks.md` выполнены.

## 6. Проверка и тестирование (QA)
- **Линтеры и типизация:** `eslint` и `tsc --noEmit` в `frontend/` и `mobile/` — чисто.
- **Тесты:** `frontend` (32 suites, 251 passed) и `mobile` (7 suites, 54 passed).
