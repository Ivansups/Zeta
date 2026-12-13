import type { ApiSchedulePair } from "./api";
import type { LessonKind } from "./types";

export type { LessonKind };

const KIND_MAP: Record<string, LessonKind> = {
  lecture: "Лекция",
  practice: "Практика",
  lab: "Лабораторная",
  seminar: "Семинар",
  лек: "Лекция",
  прак: "Практика",
  лаб: "Лабораторная",
  сем: "Семинар",
};

/** Display label for a lesson type; unknown values never pretend to be practice. */
export function lessonKindOf(
  pair: ApiSchedulePair | null | undefined,
): LessonKind {
  const raw = (pair?.lesson_type ?? "").trim().toLowerCase();
  return KIND_MAP[raw] ?? "Занятие";
}

export function lessonLocationOf(
  pair: ApiSchedulePair | null | undefined,
): string | null {
  if (!pair) {
    return null;
  }
  if (pair.room) {
    const trimmed = pair.room.trim();
    const lower = trimmed.toLowerCase();
    if (lower === "онлайн" || lower === "дистант" || lower === "online") {
      return "Онлайн";
    }
    if (lower.startsWith("ауд")) {
      return trimmed;
    }
    return `ауд. ${trimmed}`;
  }
  return pair.is_online ? "Онлайн" : null;
}

export type WeekParityFilter = "all" | "numerator" | "denominator";

export function pairMatchesParity(
  pair: ApiSchedulePair,
  parity: WeekParityFilter,
): boolean {
  if (parity === "all") {
    return true;
  }
  const value = (pair.week_parity ?? "").toLowerCase();
  if (value === "numerator" || value === "denominator") {
    return value === parity;
  }
  return true;
}
