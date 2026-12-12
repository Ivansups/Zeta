import {
  buildDateOptions,
  formatDateLabel,
  formatDeadlineDisplay,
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
});
