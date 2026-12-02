const WEEKDAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"] as const;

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
