import { currentStudyWeek, studyWeekParity } from "./week";

describe("currentStudyWeek", () => {
  it("counts weeks from the September semester start", () => {
    expect(currentStudyWeek(new Date(2026, 8, 1))).toBe(1);
    expect(currentStudyWeek(new Date(2026, 8, 8))).toBe(2);
    expect(currentStudyWeek(new Date(2026, 8, 15))).toBe(3);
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
