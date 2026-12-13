import {
  buildWeekDays,
  currentStudyWeek,
  stepDay,
  studyWeekParity,
  weekMonday,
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
    const start = new Date(2026, 8, 1, 0, 0, 0);
    const weekTwoStart = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000 - 3600 * 1000);
    // Simulate a date on Sept 8 at 00:00 where local time lost an hour:
    // Sept 8 at 00:00 is always week 2 regardless of hour-of-day.
    expect(currentStudyWeek(new Date(2026, 8, 8, 0, 0, 0))).toBe(2);
    expect(currentStudyWeek(new Date(2026, 8, 8, 23, 59, 59))).toBe(2);
    expect(weekTwoStart.getDate()).toBe(7);
    expect(currentStudyWeek(weekTwoStart)).toBe(1);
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
