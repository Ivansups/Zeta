import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { HomeworkScreen } from "./HomeworkScreen";
import { api } from "../services/api";
import type { HomeworkItem, User } from "../types";

jest.mock("../services/api", () => ({
  api: {
    getHomeworks: jest.fn(),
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

const homework: HomeworkItem = {
  id: "hw-1",
  schedulePairId: "pair-1",
  subject: "Математика",
  title: "Тестовая тема",
  description: "Тестовое описание",
  deadline: "2026-12-05T23:59:00Z",
  day: "saturday",
  subgroup: 1,
};

describe("HomeworkScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(api.getHomeworks).mockResolvedValue([homework]);
  });

  it("shows homework management actions only to elders and helpers", async () => {
    const { rerender } = await render(
      <HomeworkScreen user={elder} subgroup={1} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("add-homework-button")).toBeTruthy();
      expect(screen.getByTestId("edit-homework-hw-1")).toBeTruthy();
    });

    await rerender(<HomeworkScreen user={student} subgroup={1} />);

    await waitFor(() => {
      expect(screen.queryByTestId("add-homework-button")).toBeNull();
      expect(screen.queryByTestId("edit-homework-hw-1")).toBeNull();
    });
  });

  it("opens a prefilled form when editing a homework", async () => {
    await render(<HomeworkScreen user={elder} subgroup={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("edit-homework-hw-1")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("edit-homework-hw-1"));

    expect(screen.getByDisplayValue("Тестовая тема")).toBeTruthy();
    expect(screen.getByDisplayValue("Тестовое описание")).toBeTruthy();
  });

  it("opens an empty form from the add button", async () => {
    await render(<HomeworkScreen user={elder} subgroup={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("add-homework-button")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("add-homework-button"));

    expect(screen.getByText("Новое задание")).toBeTruthy();
    expect(screen.getByLabelText("Тема задания")).toBeTruthy();
  });

  it("reloads the list after a homework is saved", async () => {
    const createdHomework: HomeworkItem = {
      ...homework,
      id: "hw-2",
      title: "Новая тема",
      description: "Новое описание",
    };
    jest
      .mocked(api.getHomeworks)
      .mockResolvedValueOnce([homework])
      .mockResolvedValueOnce([homework, createdHomework]);
    jest.mocked(api.createHomework).mockResolvedValue(createdHomework);

    await render(<HomeworkScreen user={elder} subgroup={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("add-homework-button")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("add-homework-button"));
    await fireEvent.changeText(screen.getByLabelText("Тема задания"), "Новая тема");
    await fireEvent.changeText(
      screen.getByLabelText("Описание задания"),
      "Новое описание",
    );
    await fireEvent.press(screen.getByText("Сохранить"));

    await waitFor(() => {
      expect(api.createHomework).toHaveBeenCalledTimes(1);
      expect(api.getHomeworks).toHaveBeenCalledTimes(2);
      expect(screen.getByText("Новая тема")).toBeTruthy();
    });
  });

  it("shows an error message when loading homeworks fails", async () => {
    jest.mocked(api.getHomeworks).mockRejectedValueOnce(new Error("Ошибка сервера: 500"));

    await render(<HomeworkScreen user={elder} subgroup={1} />);

    await waitFor(() => {
      expect(screen.getByText("Ошибка сервера: 500")).toBeTruthy();
    });
  });
});
