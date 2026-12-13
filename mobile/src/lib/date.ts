import { DayOfWeek } from "../types";

const WEEKDAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"] as const;
const WEEK_DAY_KEYS: DayOfWeek[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];
const MONTHS_GENITIVE = [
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

export interface WeekDayInfo {
  key: DayOfWeek;
  label: string;
  date: Date;
  dayNumber: string;
  isToday: boolean;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** Returns a local YYYY-MM-DD date without timezone shifts. */
export function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Builds `days` consecutive dates starting from `start`. */
export function buildDateOptions(start: Date, days: number): string[] {
  const options: string[] = [];
  for (let offset = 0; offset < days; offset += 1) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset);
    options.push(toIsoDate(date));
  }
  return options;
}

/** Extracts YYYY-MM-DD from a deadline, returning null when absent or unparseable. */
export function toDateInput(deadline: string | null | undefined): string | null {
  if (!deadline || !deadline.trim()) {
    return null;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(deadline)) {
    return deadline.slice(0, 10);
  }

  const parsed = new Date(deadline);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return toIsoDate(parsed);
}

/** Formats a date as "Пн, 30.11" for the date chips. */
export function formatDateLabel(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return `${WEEKDAYS[date.getDay()]}, ${pad(day)}.${pad(month)}`;
}

/** Formats an API or mock deadline for homework card display. */
export function formatDeadlineDisplay(deadline: string | null | undefined): string {
  if (!deadline || !deadline.trim()) {
    return "Без дедлайна";
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(deadline)) {
    return formatDateLabel(deadline.slice(0, 10));
  }
  return deadline;
}

/** Backend expects a datetime; homework is due at the end of the selected day. */
export function toDeadlineIso(isoDate: string): string {
  return `${isoDate}T23:59:00`;
}

/** Returns a new Date shifted by `days` calendar days. */
export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/** Returns the Monday of the week at `weekOffset` relative to `reference`. */
export function weekMonday(reference: Date, weekOffset = 0): Date {
  const monday = addDays(reference, -((reference.getDay() + 6) % 7));
  return weekOffset === 0 ? monday : addDays(monday, weekOffset * 7);
}

/** Returns the DayOfWeek key for the given local date. */
export function currentDayOfWeek(date: Date): DayOfWeek {
  return WEEK_DAY_KEYS[(date.getDay() + 6) % 7];
}

/** Odd study weeks (from 1 September) are numerators, even weeks are denominators. */
export function studyWeekParity(date: Date): "numerator" | "denominator" {
  const semesterStartYear = date.getMonth() >= 7 ? date.getFullYear() : date.getFullYear() - 1;
  const startUtc = Date.UTC(semesterStartYear, 8, 1);
  const dateUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const elapsedDays = Math.floor((dateUtc - startUtc) / (24 * 60 * 60 * 1000));
  const weekNum = Math.max(1, Math.floor(elapsedDays / 7) + 1);
  return weekNum % 2 === 1 ? "numerator" : "denominator";
}

/** Formats a Date as "<day> <month>" in Russian genitive (e.g. "14 декабря"). */
export function formatDayHeadingDate(date: Date): string {
  return `${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]}`;
}

/** Builds the 7-day strip (Mon–Sun) for the week at `weekOffset` relative to `reference`. */
export function buildWeekDays(reference: Date, weekOffset = 0): WeekDayInfo[] {
  const monday = weekMonday(reference, weekOffset);
  return WEEK_DAY_KEYS.map((key, index) => {
    const date = addDays(monday, index);
    return {
      key,
      label: WEEKDAYS[date.getDay()],
      date,
      dayNumber: String(date.getDate()),
      isToday:
        date.getFullYear() === reference.getFullYear() &&
        date.getMonth() === reference.getMonth() &&
        date.getDate() === reference.getDate(),
    };
  });
}

/** Steps one day forward or backward, crossing week boundaries when needed. */
export function stepDay(
  currentDay: DayOfWeek,
  currentWeekOffset: number,
  delta: -1 | 1,
): { day: DayOfWeek; weekOffset: number } {
  const idx = WEEK_DAY_KEYS.indexOf(currentDay);
  const safeIdx = idx === -1 ? 0 : idx;
  const nextIdx = safeIdx + delta;
  if (nextIdx < 0) {
    return { day: WEEK_DAY_KEYS[6], weekOffset: currentWeekOffset - 1 };
  }
  if (nextIdx >= WEEK_DAY_KEYS.length) {
    return { day: WEEK_DAY_KEYS[0], weekOffset: currentWeekOffset + 1 };
  }
  return { day: WEEK_DAY_KEYS[nextIdx], weekOffset: currentWeekOffset };
}
