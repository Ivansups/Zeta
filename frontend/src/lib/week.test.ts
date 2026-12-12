import { currentStudyWeek, studyWeekParity } from "./week";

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
