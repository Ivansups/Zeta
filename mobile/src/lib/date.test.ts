import {
  buildDateOptions,
  buildWeekDays,
  currentDayOfWeek,
  formatDateLabel,
  formatDayHeadingDate,
  formatDeadlineDisplay,
  stepDay,
  studyWeekParity,
  toDateInput,
  toDeadlineIso,
} from "./date";

describe("homework date helpers", () => {
  it("builds consecutive ISO dates starting from the given day", () => {
    expect(buildDateOptions(new Date(2026, 10, 30), 3)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
    ]);
  });

  it("extracts the date part from an API deadline", () => {
    expect(toDateInput("2026-12-05T23:59:00Z")).toBe("2026-12-05");
  });

  it("returns null instead of today for missing or unparseable deadlines", () => {
    expect(toDateInput(null)).toBeNull();
    expect(toDateInput(undefined)).toBeNull();
    expect(toDateInput("")).toBeNull();
    expect(toDateInput("Без дедлайна")).toBeNull();
  });

  it("formats a human-readable date label", () => {
    expect(formatDateLabel("2026-11-30")).toBe("Пн, 30.11");
  });

  it("formats deadline display for null and ISO values", () => {
    expect(formatDeadlineDisplay(null)).toBe("Без дедлайна");
    expect(formatDeadlineDisplay("2026-11-30T23:59:00Z")).toBe("Пн, 30.11");
    expect(formatDeadlineDisplay("18 ноября, 23:59")).toBe("18 ноября, 23:59");
  });

  it("turns a date into an end-of-day deadline", () => {
    expect(toDeadlineIso("2026-12-05")).toBe("2026-12-05T23:59:00");
  });

  it("builds 7 Monday-anchored days for current, next, and previous weeks", () => {
    const wednesday = new Date(2026, 11, 9); // 2026-12-09 (Wed)
    const currentWeek = buildWeekDays(wednesday, 0);
    expect(currentWeek).toHaveLength(7);
    expect(currentWeek[0]).toMatchObject({ key: "monday", label: "Пн", dayNumber: "7" });
    expect(currentWeek[2]).toMatchObject({
      key: "wednesday",
      label: "Ср",
      dayNumber: "9",
      isToday: true,
    });
    expect(currentWeek[6]).toMatchObject({ key: "sunday", label: "Вс", dayNumber: "13" });

    const nextWeek = buildWeekDays(wednesday, 1);
    expect(nextWeek[0]).toMatchObject({ key: "monday", dayNumber: "14" });
    expect(nextWeek[6]).toMatchObject({ key: "sunday", dayNumber: "20" });

    const prevWeek = buildWeekDays(wednesday, -1);
    expect(prevWeek[0]).toMatchObject({ key: "monday", dayNumber: "30" });
    expect(prevWeek[6]).toMatchObject({ key: "sunday", dayNumber: "6" });
  });

  it("steps across week boundaries when moving past Sunday or before Monday", () => {
    expect(stepDay("sunday", 0, 1)).toEqual({ day: "monday", weekOffset: 1 });
    expect(stepDay("monday", 0, -1)).toEqual({ day: "sunday", weekOffset: -1 });
    expect(stepDay("tuesday", 1, 1)).toEqual({ day: "wednesday", weekOffset: 1 });
    expect(stepDay("tuesday", 1, -1)).toEqual({ day: "monday", weekOffset: 1 });
  });

  it("computes currentDayOfWeek, studyWeekParity, and formatDayHeadingDate", () => {
    const ref = new Date(2026, 8, 1); // 2026-09-01 (Tue, week 1 => numerator)
    expect(currentDayOfWeek(ref)).toBe("tuesday");
    expect(studyWeekParity(ref)).toBe("numerator");
    expect(studyWeekParity(new Date(2026, 8, 8))).toBe("denominator");
    expect(formatDayHeadingDate(new Date(2026, 11, 14))).toBe("14 декабря");
  });
});
