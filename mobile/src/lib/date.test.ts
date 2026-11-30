import { buildDateOptions, formatDateLabel, toDateInput, toDeadlineIso } from "./date";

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

  it("formats a human-readable date label", () => {
    expect(formatDateLabel("2026-11-30")).toBe("Пн, 30.11");
  });

  it("turns a date into an end-of-day deadline", () => {
    expect(toDeadlineIso("2026-12-05")).toBe("2026-12-05T23:59:00");
  });
});
