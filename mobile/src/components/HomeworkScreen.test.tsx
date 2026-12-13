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

const curator: User = {
  ...elder,
  id: "usr-curator",
  telegramId: "curator_1",
  firstName: "Ольга",
  role: "curator",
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
  createdById: "usr-elder",
};

describe("HomeworkScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(api.getHomeworks).mockResolvedValue([homework]);
  });

  it("shows group edit actions to elders and personal add button to students, while curator stays read-only", async () => {
    const { rerender } = await render(
      <HomeworkScreen user={elder} subgroup={1} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("add-homework-button")).toBeTruthy();
      expect(screen.getByTestId("edit-homework-hw-1")).toBeTruthy();
    });

    await rerender(<HomeworkScreen user={student} subgroup={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("add-homework-button")).toBeTruthy();
      expect(screen.getByText("+ Добавить задачу")).toBeTruthy();
      expect(screen.queryByTestId("edit-homework-hw-1")).toBeNull();
    });

    await rerender(<HomeworkScreen user={curator} subgroup={1} />);

    await waitFor(() => {
      expect(screen.queryByTestId("add-homework-button")).toBeNull();
      expect(screen.queryByTestId("edit-homework-hw-1")).toBeNull();
    });
  });

  it("lets a student create a personal task through the modal", async () => {
    jest.mocked(api.createHomework).mockResolvedValue({
      ...homework,
      id: "hw-personal",
      title: "Личная цель",
      description: "Сделать конспект",
      deadline: null,
      isPersonal: true,
      createdById: "usr-student",
    });

    await render(<HomeworkScreen user={student} subgroup={1} />);

    await waitFor(() => {
      expect(screen.getByText("+ Добавить задачу")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("+ Добавить задачу"));
    await fireEvent.changeText(screen.getByLabelText("Тема задания"), "Личная цель");
    await fireEvent.changeText(screen.getByLabelText("Описание задания"), "Сделать конспект");
    await fireEvent.press(screen.getByTestId("date-option-none"));
    await fireEvent.press(screen.getByText("Сохранить"));

    await waitFor(() => {
      expect(api.createHomework).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Личная цель",
          is_personal: true,
          deadline: null,
        }),
      );
    });
  });

  it("lets a student author edit their own approved group task without forcing is_personal", async () => {
    const ownGroupHomework: HomeworkItem = {
      ...homework,
      id: "hw-own-group",
      isPersonal: false,
      status: "approved",
      createdById: "usr-student",
    };
    jest.mocked(api.getHomeworks).mockResolvedValue([ownGroupHomework]);
    jest.mocked(api.updateHomework).mockResolvedValue({
      ...ownGroupHomework,
      description: "Обновлённое описание",
    });

    await render(<HomeworkScreen user={student} subgroup={1} />);

    await waitFor(() => {
      expect(screen.getByTestId("edit-homework-hw-own-group")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("edit-homework-hw-own-group"));
    await fireEvent.changeText(screen.getByLabelText("Описание задания"), "Обновлённое описание");
    await fireEvent.press(screen.getByText("Сохранить"));

    await waitFor(() => {
      expect(api.updateHomework).toHaveBeenCalledWith(
        "hw-own-group",
        expect.objectContaining({
          description: "Обновлённое описание",
          is_personal: false,
          schedule_pair_id: "pair-1",
        }),
      );
    });
  });

  it("displays personal, pending, and rejected badges with moderation comment (H2)", async () => {
    jest.mocked(api.getHomeworks).mockResolvedValue([
      {
        ...homework,
        id: "hw-personal",
        title: "Личный чеклист",
        isPersonal: true,
        status: "approved",
        deadline: null,
        createdById: "usr-student",
      },
      {
        ...homework,
        id: "hw-pending",
        title: "Предложение на проверку",
        isPersonal: true,
        status: "pending_approval",
        createdById: "usr-student",
      },
      {
        ...homework,
        id: "hw-rejected",
        title: "Отклонённое задание",
        isPersonal: true,
        status: "rejected",
        moderationComment: "Дубликат другого задания",
        createdById: "usr-student",
      },
    ]);

    await render(<HomeworkScreen user={student} subgroup={1} />);

    await waitFor(() => {
      expect(screen.getAllByText("Личное").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("На модерации")).toBeTruthy();
      expect(screen.getByText("Отклонено")).toBeTruthy();
      expect(screen.getByText("Причина: Дубликат другого задания")).toBeTruthy();
      expect(screen.getByText("Дедлайн: Без дедлайна")).toBeTruthy();
      expect(screen.getByTestId("edit-homework-hw-personal")).toBeTruthy();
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

  it("renders proportionally sized homework skeletons while loading", async () => {
    let resolveHomeworks!: (value: HomeworkItem[]) => void;
    jest.mocked(api.getHomeworks).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveHomeworks = resolve;
      }),
    );

    await render(<HomeworkScreen user={elder} subgroup={1} />);

    expect(screen.getByTestId("homework-skeleton")).toBeTruthy();
    expect(screen.getAllByTestId("homework-skeleton-card").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("Загрузка заданий...")).toBeNull();

    resolveHomeworks([homework]);

    await waitFor(() => {
      expect(screen.queryByTestId("homework-skeleton")).toBeNull();
      expect(screen.getByText("Тестовая тема")).toBeTruthy();
    });
  });
});
