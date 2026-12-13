import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { ScheduleScreen } from "./ScheduleScreen";
import { api } from "../services/api";
import type { HomeworkItem, SchedulePair, User } from "../types";

jest.mock("../services/api", () => ({
  api: {
    getSchedule: jest.fn(),
    getHomeworks: jest.fn(),
    getDaysWithHomework: jest.fn(),
    createHomework: jest.fn(),
    updateHomework: jest.fn(),
    deleteHomework: jest.fn(),
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const elder: User = {
  id: "usr-elder",
  telegramId: "elder_777",
  firstName: "Алексей",
  lastName: "Старостин",
  role: "elder",
  groupId: "grp-1",
  groupName: "ИУ5-11Б",
  subgroup: 1,
};

const student: User = {
  ...elder,
  id: "usr-student",
  telegramId: "student_101",
  firstName: "Иван",
  role: "student",
};

const pair: SchedulePair = {
  id: "pair-1",
  pairNumber: 1,
  timeStart: "08:30",
  timeEnd: "10:05",
  subject: "Физика",
  teacher: "Орлов П.С.",
  classroom: "лаб. 14",
  day: "monday",
  subgroup: 1,
};

const homework: HomeworkItem = {
  id: "hw-1",
  schedulePairId: "pair-1",
  subject: "Физика",
  title: "Тестовая тема",
  description: "Тестовое описание",
  deadline: "2026-12-05T23:59:00Z",
  day: "monday",
  subgroup: 1,
};

describe("ScheduleScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(api.getSchedule).mockResolvedValue([pair]);
    jest.mocked(api.getHomeworks).mockResolvedValue([homework]);
    jest.mocked(api.getDaysWithHomework).mockResolvedValue(["monday"]);
  });

  it("shows the add button on pair cards only for homework managers", async () => {
    const { rerender } = await render(
      <ScheduleScreen user={elder} subgroup={1} onSubgroupChange={jest.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText("Физика")).toBeTruthy();
      expect(screen.getByTestId("add-homework-pair-1")).toBeTruthy();
      expect(screen.getByText("📝 ДЗ: Тестовая тема")).toBeTruthy();
    });

    await rerender(
      <ScheduleScreen user={student} subgroup={1} onSubgroupChange={jest.fn()} />,
    );

    await waitFor(() => {
      expect(screen.queryByTestId("add-homework-pair-1")).toBeNull();
    });
  });

  it("ignores rejected and personal tasks when attaching homework to pairs", async () => {
    jest.mocked(api.getHomeworks).mockResolvedValue([
      {
        ...homework,
        id: "hw-rejected",
        title: "Отклонённая версия",
        status: "rejected",
      },
      {
        ...homework,
        id: "hw-personal",
        title: "Личная заметка",
        isPersonal: true,
        status: "approved",
      },
    ]);

    await render(
      <ScheduleScreen user={student} subgroup={1} onSubgroupChange={jest.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText("Физика")).toBeTruthy();
    });
    expect(screen.queryByText(/Отклонённая версия/)).toBeNull();
    expect(screen.queryByText(/Личная заметка/)).toBeNull();
  });

  it("opens the form with the pair subject prefilled", async () => {
    await render(
      <ScheduleScreen user={elder} subgroup={1} onSubgroupChange={jest.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("add-homework-pair-1")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("add-homework-pair-1"));

    expect(screen.getByText("Новое задание")).toBeTruthy();
    expect(screen.getByDisplayValue("Физика")).toBeTruthy();
  });

  it("shows an error message when loading schedule fails", async () => {
    jest.mocked(api.getSchedule).mockRejectedValueOnce(new Error("Ошибка сервера: 500"));

    await render(
      <ScheduleScreen user={elder} subgroup={1} onSubgroupChange={jest.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByText("Ошибка сервера: 500")).toBeTruthy();
    });
  });

  it("renders a 7-day strip (Mon-Sun) with real dates and supports cross-week navigation and Today reset", async () => {
    const wednesday = new Date(2026, 11, 9); // Wed, 9 Dec 2026 (week 14 => denominator)

    await render(
      <ScheduleScreen
        user={elder}
        subgroup={1}
        onSubgroupChange={jest.fn()}
        initialDate={wednesday}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("day-btn-monday")).toBeTruthy();
      expect(screen.getByTestId("day-btn-sunday")).toBeTruthy();
    });

    // Real calendar dates for Mon 7 Dec .. Sun 13 Dec 2026
    expect(screen.getByText("7")).toBeTruthy();
    expect(screen.getByText("13")).toBeTruthy();
    expect(screen.getByText(/Ср, 9 декабря/)).toBeTruthy();
    expect(screen.getByText(/Знаменатель/)).toBeTruthy();

    // Jump to Sunday (13 Dec) and step forward past Sunday -> Monday 14 Dec (next week, numerator)
    await fireEvent.press(screen.getByTestId("day-btn-sunday"));
    await waitFor(() => {
      expect(screen.getByText(/Вс, 13 декабря/)).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("next-day-btn"));
    await waitFor(() => {
      expect(screen.getByText(/Пн, 14 декабря/)).toBeTruthy();
      expect(screen.getByText(/Числитель/)).toBeTruthy();
    });
    expect(screen.getByText("20")).toBeTruthy();
    expect(api.getSchedule).toHaveBeenLastCalledWith("monday", 1, "numerator");

    // Step backward before Monday -> Sunday 13 Dec (prev week, denominator)
    await fireEvent.press(screen.getByTestId("prev-day-btn"));
    await waitFor(() => {
      expect(screen.getByText(/Вс, 13 декабря/)).toBeTruthy();
      expect(screen.getByText(/Знаменатель/)).toBeTruthy();
    });

    // Week navigation forward, then Today reset back to Wed 9 Dec
    await fireEvent.press(screen.getByTestId("next-week-btn"));
    await waitFor(() => {
      expect(screen.getByText(/Вс, 20 декабря/)).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("today-btn"));
    await waitFor(() => {
      expect(screen.getByText(/Ср, 9 декабря/)).toBeTruthy();
      expect(screen.getByText(/Знаменатель/)).toBeTruthy();
    });
  });

  it("renders proportionally sized lesson skeletons while loading schedule data", async () => {
    let resolveSchedule!: (value: SchedulePair[]) => void;
    jest.mocked(api.getSchedule).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSchedule = resolve;
      }),
    );

    await render(
      <ScheduleScreen user={elder} subgroup={1} onSubgroupChange={jest.fn()} />,
    );

    expect(screen.getByTestId("schedule-skeleton")).toBeTruthy();
    expect(screen.getAllByTestId("schedule-skeleton-card").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("В этот день занятий нет")).toBeNull();

    resolveSchedule([pair]);

    await waitFor(() => {
      expect(screen.queryByTestId("schedule-skeleton")).toBeNull();
      expect(screen.getByText("Физика")).toBeTruthy();
    });
  });
});
