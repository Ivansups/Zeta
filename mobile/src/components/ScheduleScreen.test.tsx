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
});
