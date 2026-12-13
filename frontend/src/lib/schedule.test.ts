import { apiPair } from "./test-fixtures";

import { lessonKindOf, pairMatchesParity } from "./schedule";

describe("lessonKindOf", () => {
  it("labels canonical lesson types stored by the API", () => {
    expect(lessonKindOf(apiPair({ lesson_type: "lecture" }))).toBe("Лекция");
    expect(lessonKindOf(apiPair({ lesson_type: "practice" }))).toBe("Практика");
    expect(lessonKindOf(apiPair({ lesson_type: "lab" }))).toBe("Лабораторная");
    expect(lessonKindOf(apiPair({ lesson_type: "seminar" }))).toBe("Семинар");
  });

  it("keeps mapping the legacy Russian abbreviations", () => {
    expect(lessonKindOf(apiPair({ lesson_type: "лек" }))).toBe("Лекция");
    expect(lessonKindOf(apiPair({ lesson_type: "прак" }))).toBe("Практика");
    expect(lessonKindOf(apiPair({ lesson_type: "лаб" }))).toBe("Лабораторная");
  });

  it("falls back to a neutral label instead of pretending it is a practice", () => {
    expect(lessonKindOf(apiPair({ lesson_type: "other" }))).toBe("Занятие");
    expect(lessonKindOf(apiPair({ lesson_type: "unknown" }))).toBe("Занятие");
    expect(lessonKindOf(apiPair({ lesson_type: null }))).toBe("Занятие");
    expect(lessonKindOf(null)).toBe("Занятие");
  });
});

describe("pairMatchesParity", () => {
  it("matches everything when the week parity is not restricted", () => {
    expect(pairMatchesParity(apiPair({ week_parity: "numerator" }), "all")).toBe(true);
    expect(pairMatchesParity(apiPair({ week_parity: "denominator" }), "all")).toBe(true);
  });

  it("keeps pairs that run every week", () => {
    expect(pairMatchesParity(apiPair({ week_parity: "both" }), "numerator")).toBe(true);
    expect(pairMatchesParity(apiPair({ week_parity: "both" }), "denominator")).toBe(true);
  });

  it("drops pairs of the other parity", () => {
    expect(pairMatchesParity(apiPair({ week_parity: "numerator" }), "denominator")).toBe(
      false,
    );
    expect(pairMatchesParity(apiPair({ week_parity: "denominator" }), "numerator")).toBe(
      false,
    );
  });
});
