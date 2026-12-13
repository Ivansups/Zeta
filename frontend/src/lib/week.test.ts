import {
  buildWeekDays,
  currentStudyWeek,
  stepDay,
  studyWeekParity,
  weekMonday,
  weekOffsetFor,
} from "./week";

describe("currentStudyWeek", () => {
  it("counts weeks from the September semester start", () => {
    expect(currentStudyWeek(new Date(2026, 8, 1))).toBe(1);
    expect(currentStudyWeek(new Date(2026, 8, 8))).toBe(2);
    expect(currentStudyWeek(new Date(2026, 8, 15))).toBe(3);
  });

  it("is immune to DST hour shifts when comparing calendar dates", () => {
    // Even if a date is 23 hours after local midnight (e.g. DST spring-forward),
    // calendar day difference should still yield the exact study week.
    expect(currentStudyWeek(new Date(2026, 8, 8, 0, 0, 0))).toBe(2);
    expect(currentStudyWeek(new Date(2026, 8, 8, 23, 59, 59))).toBe(2);
  });

  it("starts a new study week on Monday, not on the semester start weekday", () => {
    // Sept 1, 2026 is a Tuesday, so Aug 31–Sep 6 is week 1 and the whole
    // next calendar week is week 2.
    expect(currentStudyWeek(new Date(2026, 7, 31))).toBe(1);
    expect(currentStudyWeek(new Date(2026, 8, 6))).toBe(1);
    expect(currentStudyWeek(new Date(2026, 8, 7))).toBe(2);
    expect(currentStudyWeek(new Date(2026, 8, 13))).toBe(2);
    expect(currentStudyWeek(new Date(2026, 8, 14))).toBe(3);
  });

  it("keeps one parity for the whole calendar week", () => {
    const monday = new Date(2026, 11, 7);
    for (let day = 0; day < 7; day += 1) {
      const date = new Date(2026, 11, 7 + day);
      expect(currentStudyWeek(date)).toBe(currentStudyWeek(monday));
      expect(studyWeekParity(date)).toBe(studyWeekParity(monday));
    }
  });
});

describe("studyWeekParity", () => {
  it("maps odd study weeks to the numerator", () => {
    expect(studyWeekParity(new Date(2026, 8, 1))).toBe("numerator");
    expect(studyWeekParity(new Date(2026, 8, 15))).toBe("numerator");
  });

  it("maps even study weeks to the denominator", () => {
    expect(studyWeekParity(new Date(2026, 8, 8))).toBe("denominator");
    expect(studyWeekParity(new Date(2026, 8, 22))).toBe("denominator");
  });
});

describe("weekMonday & buildWeekDays", () => {
  it("computes Monday and 7 days for weekOffset 0, +1, and -1", () => {
    const wednesday = new Date(2026, 8, 9); // Wed, Sep 9, 2026
    const curMon = weekMonday(wednesday, 0);
    expect(curMon.getFullYear()).toBe(2026);
    expect(curMon.getMonth()).toBe(8);
    expect(curMon.getDate()).toBe(7);

    const nextDays = buildWeekDays(wednesday, 1);
    expect(nextDays).toHaveLength(7);
    expect(nextDays[0].dayName).toBe("Понедельник");
    expect(nextDays[0].dayNumber).toBe(14);
    expect(nextDays[6].dayName).toBe("Воскресенье");
    expect(nextDays[6].dayNumber).toBe(20);

    const prevDays = buildWeekDays(wednesday, -1);
    expect(prevDays[0].dayNumber).toBe(31); // Aug 31
    expect(prevDays[6].dayNumber).toBe(6); // Sep 6
  });
});

describe("stepDay", () => {
  it("steps forward past Sunday into Monday of next week", () => {
    expect(stepDay("Воскресенье", 0, 1)).toEqual({
      dayName: "Понедельник",
      weekOffset: 1,
    });
  });

  it("steps backward before Monday into Sunday of previous week", () => {
    expect(stepDay("Понедельник", 0, -1)).toEqual({
      dayName: "Воскресенье",
      weekOffset: -1,
    });
  });

  it("steps within the same week when not on a boundary", () => {
    expect(stepDay("Среда", 2, 1)).toEqual({
      dayName: "Четверг",
      weekOffset: 2,
    });
    expect(stepDay("Среда", 2, -1)).toEqual({
      dayName: "Вторник",
      weekOffset: 2,
    });
  });
});

describe("weekOffsetFor", () => {
  it("counts the week difference between two dates", () => {
    const reference = new Date(2026, 11, 13); // Sunday
    expect(weekOffsetFor(new Date(2026, 11, 14), reference)).toBe(1);
    expect(weekOffsetFor(new Date(2026, 11, 20), reference)).toBe(1);
    expect(weekOffsetFor(new Date(2026, 11, 7), reference)).toBe(0);
    expect(weekOffsetFor(new Date(2026, 10, 30), reference)).toBe(-1);
    expect(weekOffsetFor(new Date(2026, 11, 28), reference)).toBe(3);
  });
});
