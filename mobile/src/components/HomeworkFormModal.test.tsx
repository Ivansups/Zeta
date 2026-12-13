import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { HomeworkFormModal } from "./HomeworkFormModal";
import { api } from "../services/api";
import type { HomeworkItem, SchedulePair } from "../types";

jest.mock("../services/api", () => ({
  api: {
    createHomework: jest.fn(),
    updateHomework: jest.fn(),
    deleteHomework: jest.fn(),
    parseHomework: jest.fn(),
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
  subject: "Математика",
  title: "Старая тема",
  description: "Старое описание",
  deadline: "2026-12-05T23:59:00Z",
  day: "saturday",
  subgroup: 2,
};

const savedHomework: HomeworkItem = {
  ...homework,
  title: "Новая тема",
  description: "Новое описание",
};

describe("HomeworkFormModal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("validates required fields before saving", async () => {
    await render(
      <HomeworkFormModal
        pair={pair}
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );

    await fireEvent.press(screen.getByText("Сохранить"));

    expect(screen.getByText("Укажите тему задания")).toBeTruthy();
    expect(screen.getByText("Добавьте описание задания")).toBeTruthy();
    expect(api.createHomework).not.toHaveBeenCalled();
  });

  it("creates a homework for the selected pair", async () => {
    jest.mocked(api.createHomework).mockResolvedValue(savedHomework);

    const onSaved = jest.fn();
    await render(
      <HomeworkFormModal
        pair={pair}
        onClose={jest.fn()}
        onSaved={onSaved}
      />,
    );

    await fireEvent.changeText(screen.getByLabelText("Тема задания"), "Новая тема");
    await fireEvent.changeText(
      screen.getByLabelText("Описание задания"),
      "Новое описание",
    );
    await fireEvent.press(screen.getByText("Сохранить"));

    await waitFor(() => {
      expect(api.createHomework).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Новая тема",
          description: "Новое описание",
          subject: "Физика",
          subgroup: 1,
          schedule_pair_id: "pair-1",
          deadline: expect.stringMatching(/T23:59:00$/),
        }),
      );
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("prefills and updates an existing homework", async () => {
    jest.mocked(api.updateHomework).mockResolvedValue(savedHomework);

    const onSaved = jest.fn();
    await render(
      <HomeworkFormModal
        homework={homework}
        onClose={jest.fn()}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByDisplayValue("Старая тема")).toBeTruthy();
    expect(screen.getByDisplayValue("Старое описание")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Тема задания"), "Новая тема");
    await fireEvent.changeText(
      screen.getByLabelText("Описание задания"),
      "Новое описание",
    );
    await fireEvent.press(screen.getByText("Сохранить"));

    await waitFor(() => {
      expect(api.updateHomework).toHaveBeenCalledWith(
        "hw-1",
        expect.objectContaining({
          title: "Новая тема",
          description: "Новое описание",
          subgroup: 2,
          schedule_pair_id: "pair-1",
          deadline: "2026-12-05T23:59:00",
        }),
      );
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("preserves null deadline when editing a backlog task without deadline (C1)", async () => {
    const backlogHomework: HomeworkItem = {
      ...homework,
      id: "hw-backlog",
      deadline: null,
      schedulePairId: undefined,
    };
    jest.mocked(api.updateHomework).mockResolvedValue(backlogHomework);

    const onSaved = jest.fn();
    await render(
      <HomeworkFormModal
        homework={backlogHomework}
        onClose={jest.fn()}
        onSaved={onSaved}
      />,
    );

    await fireEvent.press(screen.getByText("Сохранить"));

    await waitFor(() => {
      expect(api.updateHomework).toHaveBeenCalledWith(
        "hw-backlog",
        expect.objectContaining({
          deadline: null,
        }),
      );
    });
  });

  it("allows selecting no deadline when creating a task", async () => {
    jest.mocked(api.createHomework).mockResolvedValue({ ...savedHomework, deadline: null });

    await render(
      <HomeworkFormModal
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );

    await fireEvent.changeText(screen.getByLabelText("Тема задания"), "Личная задача");
    await fireEvent.changeText(screen.getByLabelText("Описание задания"), "Прочитать книгу");
    await fireEvent.press(screen.getByTestId("date-option-none"));
    await fireEvent.press(screen.getByText("Сохранить"));

    await waitFor(() => {
      expect(api.createHomework).toHaveBeenCalledWith(
        expect.objectContaining({
          deadline: null,
        }),
      );
    });
  });

  it("forces is_personal without schedule_pair_id when forcePersonal is enabled", async () => {
    jest.mocked(api.createHomework).mockResolvedValue({
      ...savedHomework,
      isPersonal: true,
      schedulePairId: undefined,
    });

    await render(
      <HomeworkFormModal
        forcePersonal
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );

    await fireEvent.changeText(screen.getByLabelText("Тема задания"), "Личная заметка");
    await fireEvent.changeText(screen.getByLabelText("Описание задания"), "Подготовить конспект");
    await fireEvent.press(screen.getByText("Сохранить"));

    await waitFor(() => {
      expect(api.createHomework).toHaveBeenCalledWith(
        expect.objectContaining({
          is_personal: true,
          schedule_pair_id: undefined,
        }),
      );
    });
  });

  it("deletes a homework only after confirmation", async () => {
    jest.mocked(api.deleteHomework).mockResolvedValue(undefined);

    const onSaved = jest.fn();
    await render(
      <HomeworkFormModal
        homework={homework}
        onClose={jest.fn()}
        onSaved={onSaved}
      />,
    );

    await fireEvent.press(screen.getByText("Удалить задание"));
    expect(api.deleteHomework).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText("Подтвердить удаление"));

    await waitFor(() => {
      expect(api.deleteHomework).toHaveBeenCalledWith("hw-1");
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("shows fallback title when opened without a pair or subject", async () => {
    await render(
      <HomeworkFormModal
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );

    expect(screen.getByText("Домашнее задание")).toBeTruthy();
  });

  it("analyzes and fine-tunes description with AI button and prefills fields", async () => {
    jest.mocked(api.parseHomework).mockResolvedValue({
      subject: "Математический анализ",
      description: "Решить задачи №12–18.",
      deadline: "2026-12-17T00:00:00Z",
      subgroup: 2,
    });

    await render(
      <HomeworkFormModal
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );

    await fireEvent.changeText(
      screen.getByLabelText("Описание задания"),
      "по матану 12-18 2 подгруппа",
    );
    await fireEvent.press(screen.getByText("Улучшить с AI"));

    await waitFor(() => {
      expect(api.parseHomework).toHaveBeenCalledWith("по матану 12-18 2 подгруппа");
      expect(screen.getAllByDisplayValue("Математический анализ").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByDisplayValue("Решить задачи №12–18.")).toBeTruthy();
    });
  });
});
