import type { ApiHomework, ApiSchedulePair } from "./api";
import { deadlineDate, localIsoDate } from "./dates";
import { weekMonday } from "./week";

/** A schedule pair together with the calendar date it is rendered for. */
export type DatedPair = {
  pair: ApiSchedulePair;
  date: string;
};

export function isApprovedGroupHomework(homework: ApiHomework): boolean {
  return !homework.is_personal && (!homework.status || homework.status === "approved");
}

/** First Monday of the calendar week the ISO date belongs to. */
function weekStart(dateIso: string): string {
  const [year, month, day] = dateIso.slice(0, 10).split("-").map(Number);
  return localIsoDate(weekMonday(new Date(year, month - 1, day)));
}

/**
 * Date a homework belongs to.
 *
 * ``lesson_date`` is the lesson the task was given at; older rows only carry a
 * deadline (or nothing), so their deadline day (or creation day) stands in.
 */
function homeworkDate(homework: ApiHomework): string | null {
  if (homework.lesson_date) {
    return homework.lesson_date.slice(0, 10);
  }
  if (homework.deadline) {
    return deadlineDate(homework.deadline);
  }
  if (homework.created_at) {
    return localIsoDate(new Date(homework.created_at));
  }
  return null;
}

function dateMatches(homework: ApiHomework, date: string): boolean {
  const own = homeworkDate(homework);
  if (!own) {
    return false;
  }
  return homework.lesson_date ? own === date : weekStart(own) === weekStart(date);
}

function subgroupMatches(homework: ApiHomework, pair: ApiSchedulePair): boolean {
  return !homework.subgroup || homework.subgroup === pair.subgroup;
}

function subjectMatches(homework: ApiHomework, pair: ApiSchedulePair): boolean {
  const subject = (homework.subject ?? homework.title ?? "").trim().toLowerCase();
  return subject !== "" && subject === pair.subject.trim().toLowerCase();
}

function sortPairs(pairs: DatedPair[]): DatedPair[] {
  return [...pairs].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.pair.pair_number - b.pair.pair_number ||
      (a.pair.subgroup ?? 0) - (b.pair.subgroup ?? 0),
  );
}

/**
 * Bind homeworks to the lessons of one displayed week.
 *
 * A task goes to the exact pair and date it was given at. Rows without a pair
 * binding (bot drafts) or without a lesson date (legacy) are limited to their
 * week and claimed by the first matching lesson, so one task never shows up on
 * both the lecture and the practice of the same subject.
 */
export function assignHomeworks(
  pairs: DatedPair[],
  homeworks: ApiHomework[],
): Map<string, ApiHomework> {
  const assigned = new Map<string, ApiHomework>();
  const claimed = new Set<string>();
  const candidates = homeworks.filter(isApprovedGroupHomework);
  const ordered = sortPairs(pairs);

  for (const { pair, date } of ordered) {
    const homework = candidates.find(
      (item) =>
        !claimed.has(item.id) &&
        item.schedule_pair_id === pair.id &&
        subgroupMatches(item, pair) &&
        dateMatches(item, date),
    );
    if (homework) {
      assigned.set(pair.id, homework);
      claimed.add(homework.id);
    }
  }

  for (const { pair, date } of ordered) {
    if (assigned.has(pair.id)) {
      continue;
    }
    const homework = candidates.find(
      (item) =>
        !claimed.has(item.id) &&
        !item.schedule_pair_id &&
        subgroupMatches(item, pair) &&
        subjectMatches(item, pair) &&
        dateMatches(item, date),
    );
    if (homework) {
      assigned.set(pair.id, homework);
      claimed.add(homework.id);
    }
  }

  return assigned;
}
