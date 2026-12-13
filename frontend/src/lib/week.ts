/** Calendar helpers: no demo data, only real dates. */

export const WEEK_DAYS = [
  "Понедельник",
  "Вторник",
  "Среда",
  "Четверг",
  "Пятница",
  "Суббота",
  "Воскресенье",
] as const;

const SHORT_WEEK_DAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"] as const;

const MONTHS = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
] as const;

export function currentDayName(date: Date): string {
  return WEEK_DAYS[(date.getDay() + 6) % 7];
}

export function shortDayName(date: Date): string {
  return SHORT_WEEK_DAYS[date.getDay()];
}

export function formatDayCaption(date: Date): string {
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function currentSemesterLabel(date: Date): string {
  const month = date.getMonth();
  return month >= 7 || month === 0 ? "Осенний семестр" : "Весенний семестр";
}

export function currentStudyWeek(date: Date): number {
  const semesterStartYear = date.getMonth() >= 7 ? date.getFullYear() : date.getFullYear() - 1;
  // Weeks are counted from the Monday of the week the semester starts in:
  // the semester start itself may fall mid-week (Sept 1, 2026 is a Tuesday).
  const start = weekMonday(new Date(semesterStartYear, 8, 1));
  const monday = weekMonday(date);
  const elapsedDays = Math.round(
    (calendarDay(monday) - calendarDay(start)) / (24 * 60 * 60 * 1000),
  );
  return Math.max(1, Math.floor(elapsedDays / 7) + 1);
}

/** Local calendar day as a UTC timestamp, so DST shifts never move the day. */
function calendarDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Odd study weeks are numerators, even weeks are denominators. */
export function studyWeekParity(date: Date): "numerator" | "denominator" {
  return currentStudyWeek(date) % 2 === 1 ? "numerator" : "denominator";
}

export interface WeekDayInfo {
  dayName: (typeof WEEK_DAYS)[number];
  date: Date;
  label: string;
  dayNumber: number;
  isToday: boolean;
}

/** Returns the Monday of the week at `weekOffset` relative to `reference`. */
export function weekMonday(reference: Date, weekOffset = 0): Date {
  const monday = addDays(reference, -((reference.getDay() + 6) % 7));
  return weekOffset === 0 ? monday : addDays(monday, weekOffset * 7);
}

/** Whole weeks between the week of `date` and the week of `reference`. */
export function weekOffsetFor(date: Date, reference: Date): number {
  const diff = calendarDay(weekMonday(date)) - calendarDay(weekMonday(reference));
  return Math.round(diff / (7 * 24 * 60 * 60 * 1000));
}

/** Builds the 7-day strip (Mon–Sun) for the week at `weekOffset` relative to `reference`. */
export function buildWeekDays(reference: Date, weekOffset = 0): WeekDayInfo[] {
  const monday = weekMonday(reference, weekOffset);
  return WEEK_DAYS.map((dayName, index) => {
    const date = addDays(monday, index);
    return {
      dayName,
      date,
      label: shortDayName(date),
      dayNumber: date.getDate(),
      isToday:
        date.getFullYear() === reference.getFullYear() &&
        date.getMonth() === reference.getMonth() &&
        date.getDate() === reference.getDate(),
    };
  });
}

/** Steps one day forward or backward, crossing week boundaries when needed. */
export function stepDay(
  currentDay: string,
  currentWeekOffset: number,
  delta: -1 | 1,
): { dayName: (typeof WEEK_DAYS)[number]; weekOffset: number } {
  const idx = WEEK_DAYS.indexOf(currentDay as (typeof WEEK_DAYS)[number]);
  const safeIdx = idx === -1 ? 0 : idx;
  const nextIdx = safeIdx + delta;
  if (nextIdx < 0) {
    return { dayName: WEEK_DAYS[6], weekOffset: currentWeekOffset - 1 };
  }
  if (nextIdx >= WEEK_DAYS.length) {
    return { dayName: WEEK_DAYS[0], weekOffset: currentWeekOffset + 1 };
  }
  return { dayName: WEEK_DAYS[nextIdx], weekOffset: currentWeekOffset };
}
