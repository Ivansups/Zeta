import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { api } from "@/lib/api";
import { localIsoDate } from "@/lib/dates";
import { addDays } from "@/lib/week";
import { apiHomework, apiPair, apiUser } from "@/lib/test-fixtures";

import { HomeworkBoard } from "./homework-board";
import { UserProvider } from "./user-provider";

jest.mock("@/lib/api", () => ({
  api: {
    getMe: jest.fn(),
    getHomeworks: jest.fn(),
    getWeekSchedule: jest.fn(),
    toggleHomeworkCompletion: jest.fn(),
    suggestHomework: jest.fn(),
    recallHomework: jest.fn(),
    moderateHomework: jest.fn(),
    updateParticipantStatus: jest.fn(),
    createHomework: jest.fn(),
    updateHomework: jest.fn(),
    deleteHomework: jest.fn(),
  },
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

const mockedApi = api as jest.Mocked<typeof api>;

function deadlineInDays(days: number): string {
  const date = addDays(new Date(), days);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}T12:00:00Z`;
}

beforeEach(() => {
  mockedApi.getMe.mockResolvedValue(apiUser({ id: "me", role: "elder" }));
  mockedApi.getHomeworks.mockResolvedValue([
    apiHomework({
      id: "hw-today",
      description: "Исследовать ряды на сходимость",
      subgroup: 1,
      schedule_pair_id: "pair-math",
      deadline: deadlineInDays(0),
      created_by_id: "me",
      is_completed: false,
    }),
    apiHomework({
      id: "hw-later",
      description: "Подготовить доклад по истории",
      schedule_pair_id: "pair-history",
      deadline: deadlineInDays(10),
      created_by_id: "user-2",
    }),
    apiHomework({
      id: "hw-overdue",
      description: "Сдать лабораторную по Python",
      subject: "Программирование на Python",
      schedule_pair_id: null,
      deadline: deadlineInDays(-2),
      created_by_id: "user-3",
    }),
    apiHomework({
      id: "hw-backlog",
      description: "Прочитать дополнительную литературу",
      subject: "Базы данных",
      schedule_pair_id: null,
      deadline: null,
      created_by_id: "me",
      is_personal: true,
      status: "approved",
    }),
  ]);
  mockedApi.getWeekSchedule.mockResolvedValue([
    apiPair({
      id: "pair-math",
      subject: "Математический анализ",
      lesson_type: "лек",
      room: "101",
      start_time: "09:00:00",
    }),
    apiPair({
      id: "pair-history",
      subject: "История России",
      lesson_type: "прак",
      room: null,
      is_online: true,
    }),
  ]);
  mockedApi.toggleHomeworkCompletion.mockResolvedValue({
    homework_id: "hw-today",
    is_completed: true,
  });
  mockedApi.suggestHomework.mockImplementation(async (id) =>
    apiHomework({
      id,
      description: "Прочитать дополнительную литературу",
      is_personal: true,
      status: "pending_approval",
      created_by_id: "me",
    }),
  );
  mockedApi.recallHomework.mockImplementation(async (id) =>
    apiHomework({
      id,
      description: "Прочитать дополнительную литературу",
      is_personal: true,
      status: "recalled",
      created_by_id: "me",
    }),
  );
  mockedApi.moderateHomework.mockImplementation(async (id, data) =>
    apiHomework({
      id,
      title: data.title ?? "Одобренное ДЗ",
      description: data.description ?? "Описание",
      is_personal: false,
      status: "approved",
    }),
  );
  mockedApi.updateParticipantStatus.mockImplementation(async (_hwId, userId, isSubmitted) => ({
    id: "part-1",
    homework_id: "hw-with-parts",
    user_id: userId,
    is_submitted: isSubmitted,
    submitted_at: isSubmitted ? new Date().toISOString() : null,
  }));
});

afterEach(() => {
  jest.clearAllMocks();
});

describe("HomeworkBoard", () => {
  it("starts the homework requests before the profile arrives", async () => {
    let resolveMe: (user: Awaited<ReturnType<typeof api.getMe>>) => void = () => {};
    mockedApi.getMe.mockReturnValue(
      new Promise((resolve) => {
        resolveMe = resolve;
      }),
    );

    render(<HomeworkBoard />, { wrapper: UserProvider });

    await waitFor(() => {
      expect(mockedApi.getHomeworks).toHaveBeenCalledWith(
        undefined,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(mockedApi.getWeekSchedule).toHaveBeenCalledWith(
        {},
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    await act(async () => {
      resolveMe(apiUser({ id: "me", role: "elder" }));
    });
  });

  it("keeps the loading skeleton out of the summary line", async () => {
    mockedApi.getHomeworks.mockReturnValue(new Promise(() => {}));

    const { container } = render(<HomeworkBoard />, { wrapper: UserProvider });

    await waitFor(() => {
      expect(container.querySelector(".skeleton-kanban")).toBeInTheDocument();
    });
    const summary = container.querySelector(".homework-board-summary");
    expect(summary?.querySelector(".skeleton-kanban")).toBeNull();
    expect(summary?.querySelector(".skeleton-bar")).toBeInTheDocument();
  });

  it("groups homeworks into overdue, today, tomorrow, later and backlog columns", async () => {
    render(<HomeworkBoard />, { wrapper: UserProvider });

    expect(await screen.findByText("Исследовать ряды на сходимость")).toBeInTheDocument();
    const later = screen.getByRole("region", { name: "Позже" });
    expect(
      within(later).getByText("Подготовить доклад по истории"),
    ).toBeInTheDocument();
    const overdue = screen.getByRole("region", { name: "Просрочено" });
    expect(
      within(overdue).getByText("Сдать лабораторную по Python"),
    ).toBeInTheDocument();
    const backlog = screen.getByRole("region", { name: "Без срока" });
    expect(
      within(backlog).getByText("Прочитать дополнительную литературу"),
    ).toBeInTheDocument();
  });

  it("uses the real lesson type and room of the schedule pair", async () => {
    render(<HomeworkBoard />, { wrapper: UserProvider });

    const mathCard = (await screen.findByText("Исследовать ряды на сходимость")).closest(
      "article",
    )!;
    expect(within(mathCard).getByText("Лекция")).toBeInTheDocument();
    expect(within(mathCard).getByText("ауд. 101")).toBeInTheDocument();

    const historyCard = screen
      .getByText("Подготовить доклад по истории")
      .closest("article")!;
    expect(within(historyCard).getByText("Практика")).toBeInTheDocument();
    expect(within(historyCard).getByText("Онлайн")).toBeInTheDocument();
  });

  it("links to the schedule pair, not to the homework id", async () => {
    render(<HomeworkBoard />, { wrapper: UserProvider });

    const mathCard = (await screen.findByText("Исследовать ряды на сходимость")).closest(
      "article",
    )!;
    expect(within(mathCard).getByRole("link", { name: /К паре/ })).toHaveAttribute(
      "href",
      `/?lesson=pair-math&date=${localIsoDate(new Date())}`,
    );

    const overdueCard = screen
      .getByText("Сдать лабораторную по Python")
      .closest("article")!;
    expect(within(overdueCard).queryByRole("link", { name: /К паре/ })).toBeNull();
  });

  it("keeps the backlog below a four-column timeline and can collapse it", async () => {
    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Исследовать ряды на сходимость");
    const grid = document.querySelector(".kanban-grid")!;
    expect(grid.querySelectorAll(".kanban-column")).toHaveLength(4);
    expect(
      within(grid as HTMLElement).queryByText("Без срока"),
    ).not.toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: /Без срока/ });
    expect(
      screen.getByText("Прочитать дополнительную литературу"),
    ).toBeInTheDocument();

    await user.click(toggle);
    expect(
      screen.queryByText("Прочитать дополнительную литературу"),
    ).not.toBeInTheDocument();

    await user.click(toggle);
    expect(
      screen.getByText("Прочитать дополнительную литературу"),
    ).toBeInTheDocument();
  });

  it("shows the backlog count in calendar mode", async () => {
    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Исследовать ряды на сходимость");
    await user.click(screen.getByRole("button", { name: "По дням недели" }));

    expect(screen.getByText(/В бэклоге: 1/)).toBeInTheDocument();
  });

  it("does not bind a personal task to a matching lesson by subject", async () => {
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-personal",
        title: "Математический анализ",
        subject: "Математический анализ",
        description: "Личная задача по матану",
        deadline: null,
        is_personal: true,
        status: "approved",
        schedule_pair_id: null,
      }),
    ]);

    render(<HomeworkBoard />, { wrapper: UserProvider });

    const card = (
      await screen.findByText("Личная задача по матану")
    ).closest("article")!;
    expect(within(card).queryByRole("link", { name: /К паре/ })).toBeNull();
    expect(within(card).queryByText("Лекция")).toBeNull();
  });

  it("filters by subgroup and keeps group-wide homework visible", async () => {
    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Исследовать ряды на сходимость");
    await user.click(screen.getByRole("button", { name: "Подгруппа 2" }));

    expect(
      screen.queryByText("Исследовать ряды на сходимость"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Сдать лабораторную по Python")).toBeInTheDocument();
    expect(
      screen.getByText("Подготовить доклад по истории"),
    ).toBeInTheDocument();
  });

  it("switches to calendar mode by weekdays and displays 7 days", async () => {
    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Исследовать ряды на сходимость");
    await user.click(screen.getByRole("button", { name: "По дням недели" }));

    expect(screen.getByText("Задания на неделю")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Навигация по неделям" })).toBeInTheDocument();

    expect(screen.getByText("Понедельник")).toBeInTheDocument();
    expect(screen.getByText("Вторник")).toBeInTheDocument();
    expect(screen.getByText("Среда")).toBeInTheDocument();
    expect(screen.getByText("Четверг")).toBeInTheDocument();
    expect(screen.getByText("Пятница")).toBeInTheDocument();
    expect(screen.getByText("Суббота")).toBeInTheDocument();
    expect(screen.getByText("Воскресенье")).toBeInTheDocument();

    expect(screen.getByText("Исследовать ряды на сходимость")).toBeInTheDocument();
  });

  it("supports week navigation in calendar mode", async () => {
    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Исследовать ряды на сходимость");
    await user.click(screen.getByRole("button", { name: "По дням недели" }));

    expect(screen.getByText("Текущая неделя")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Следующая неделя" }));
    expect(screen.getByRole("button", { name: "Вернуться к текущей" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Вернуться к текущей" }));
    expect(screen.getByText("Текущая неделя")).toBeInTheDocument();
  });

  it("toggles personal completion status when clicking the complete button", async () => {
    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    const todaySection = await screen.findByRole("region", { name: "Сегодня" });
    const completeBtn = within(todaySection).getByRole("button", {
      name: "Отметить выполненным",
    });
    await user.click(completeBtn);

    expect(mockedApi.toggleHomeworkCompletion).toHaveBeenCalledWith("hw-today");
    expect(
      within(todaySection).getByRole("button", { name: "Отметить невыполненным" }),
    ).toBeInTheDocument();
  });

  it("allows author to suggest a personal task to the group", async () => {
    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Прочитать дополнительную литературу");
    const suggestBtn = screen.getByRole("button", { name: "Предложить в группу" });
    await user.click(suggestBtn);

    expect(mockedApi.suggestHomework).toHaveBeenCalledWith("hw-backlog");
    expect(await screen.findByText("На модерации")).toBeInTheDocument();
  });

  it("allows elder to open moderation modal and approve pending task", async () => {
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-pending",
        title: "Конспект лекции",
        description: "Конспект 5 главы",
        subject: "Физика",
        status: "pending_approval",
        is_personal: true,
        created_by_id: "other-user",
        deadline: deadlineInDays(3),
      }),
    ]);

    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Конспект 5 главы");
    expect(screen.getByText("На модерации")).toBeInTheDocument();

    const moderateBtn = screen.getByRole("button", { name: "Модерация" });
    await user.click(moderateBtn);

    expect(await screen.findByRole("heading", { name: "Предложение задания в группу" })).toBeInTheDocument();

    const approveBtn = screen.getByRole("button", { name: /Одобрить и опубликовать/i });
    await user.click(approveBtn);

    expect(mockedApi.moderateHomework).toHaveBeenCalledWith("hw-pending", expect.objectContaining({
      action: "approve",
    }));
  });

  it("removes a rejected proposal from the moderator board", async () => {
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-pending",
        title: "Конспект лекции",
        description: "Конспект 5 главы",
        subject: "Физика",
        status: "pending_approval",
        is_personal: true,
        created_by_id: "other-user",
        deadline: deadlineInDays(3),
      }),
    ]);
    mockedApi.moderateHomework.mockResolvedValue(
      apiHomework({
        id: "hw-pending",
        title: "Конспект лекции",
        description: "Конспект 5 главы",
        status: "rejected",
        is_personal: true,
        moderation_comment: "Задание отменено",
      }),
    );

    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Конспект 5 главы");
    await user.click(screen.getByRole("button", { name: "Модерация" }));
    await user.click(screen.getByRole("button", { name: "Отклонить" }));
    await user.type(
      screen.getByLabelText(/Причина отклонения/),
      "Задание отменено",
    );
    await user.click(screen.getByRole("button", { name: "Подтвердить отклонение" }));

    await waitFor(() =>
      expect(screen.queryByText("Конспект 5 главы")).not.toBeInTheDocument(),
    );
  });

  it("closes the moderation modal on Escape", async () => {
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-pending",
        title: "Конспект лекции",
        description: "Конспект 5 главы",
        subject: "Физика",
        status: "pending_approval",
        is_personal: true,
        created_by_id: "other-user",
        deadline: deadlineInDays(3),
      }),
    ]);

    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Конспект 5 главы");
    await user.click(screen.getByRole("button", { name: "Модерация" }));

    expect(screen.getByRole("dialog")).toHaveAccessibleName(
      "Предложение задания в группу",
    );
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("displays participants and allows elder to toggle submission status", async () => {
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-participants",
        title: "Лабораторная работа",
        description: "Сдать отчет по лабе",
        deadline: deadlineInDays(1),
        participants: [
          {
            user_id: "student-1",
            is_submitted: false,
            submitted_at: null,
          },
        ],
      }),
    ]);

    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Сдать отчет по лабе");
    expect(screen.getByText("Участники задания:")).toBeInTheDocument();

    const partBtn = screen.getByRole("button", { name: /Студент stud/i });
    expect(partBtn).toBeInTheDocument();
    await user.click(partBtn);

    expect(mockedApi.updateParticipantStatus).toHaveBeenCalledWith(
      "hw-participants",
      "student-1",
      true,
    );
  });

  it("shows participant display names instead of uuid prefixes", async () => {
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-participants-named",
        title: "Лабораторная работа",
        description: "Сдать отчет по лабе",
        deadline: deadlineInDays(1),
        participants: [
          {
            user_id: "student-1",
            display_name: "Иван Петров",
            is_submitted: false,
            submitted_at: null,
          },
        ],
      }),
    ]);

    render(<HomeworkBoard />, { wrapper: UserProvider });

    expect(
      await screen.findByRole("button", { name: /Иван Петров/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Студент stud/i)).not.toBeInTheDocument();
  });

  it("keeps personal tasks visible regardless of the subgroup filter", async () => {
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-personal-2",
        title: "Личная задача",
        description: "Личная задача второй подгруппы",
        subgroup: 2,
        is_personal: true,
        deadline: null,
      }),
    ]);

    render(<HomeworkBoard />, { wrapper: UserProvider });

    expect(
      await screen.findByText("Личная задача второй подгруппы"),
    ).toBeInTheDocument();
  });

  it("shows an error and keeps state when completion fails", async () => {
    mockedApi.toggleHomeworkCompletion.mockRejectedValueOnce(
      new Error("Нет доступа"),
    );

    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Исследовать ряды на сходимость");
    const todaySection = screen.getByRole("region", { name: "Сегодня" });
    await user.click(
      within(todaySection).getByRole("button", {
        name: "Отметить выполненным",
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Нет доступа");
    expect(
      within(todaySection).getByRole("button", {
        name: "Отметить выполненным",
      }),
    ).toBeInTheDocument();
  });

  it("shows an error and keeps participant state when the update fails", async () => {
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-participants",
        title: "Лабораторная работа",
        description: "Сдать отчет по лабе",
        deadline: deadlineInDays(1),
        participants: [
          {
            user_id: "student-1",
            display_name: "Иван Петров",
            is_submitted: false,
            submitted_at: null,
          },
        ],
      }),
    ]);
    mockedApi.updateParticipantStatus.mockRejectedValueOnce(
      new Error("Ошибка сервера"),
    );

    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Сдать отчет по лабе");
    await user.click(screen.getByRole("button", { name: /Иван Петров/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Ошибка сервера");
    expect(screen.getByRole("button", { name: /Иван Петров/ })).toHaveTextContent(
      "—",
    );
  });

  it("shows the current pair name instead of a stale homework subject", async () => {
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-renamed",
        subject: "Старое название пары",
        schedule_pair_id: "pair-math",
        deadline: deadlineInDays(0),
        created_by_id: "me",
      }),
    ]);
    mockedApi.getWeekSchedule.mockResolvedValue([
      apiPair({ id: "pair-math", subject: "Новое название пары" }),
    ]);

    render(<HomeworkBoard />, { wrapper: UserProvider });

    expect(
      await screen.findByRole("heading", { name: "Новое название пары" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Старое название пары")).not.toBeInTheDocument();
  });

  it("opens the full homework in a modal with a copy action", async () => {
    const user = userEvent.setup();
    render(<HomeworkBoard />, { wrapper: UserProvider });

    await screen.findByText("Исследовать ряды на сходимость");
    await user.click(
      screen.getByRole("button", {
        name: "Открыть задание Математический анализ",
      }),
    );

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText("Исследовать ряды на сходимость"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /Скопировать/ }),
    ).toBeInTheDocument();
  });

  it("shows onboarding instead of an empty board when the user has no group", async () => {
    mockedApi.getMe.mockResolvedValue(
      apiUser({ id: "new-user", group_id: null, group_name: null }),
    );

    render(<HomeworkBoard />, { wrapper: UserProvider });

    expect(
      await screen.findByRole("heading", { name: "Настройте учебную группу" }),
    ).toBeInTheDocument();
    expect(mockedApi.getHomeworks).toHaveBeenCalled();
  });

  it("lets students create a personal task from the board while hiding creation from curators", async () => {
    const user = userEvent.setup();
    mockedApi.getMe.mockResolvedValue(apiUser({ id: "student-1", role: "student" }));
    mockedApi.getHomeworks.mockResolvedValue([]);
    mockedApi.createHomework.mockResolvedValue(
      apiHomework({
        id: "hw-personal-new",
        title: "Свой план",
        description: "Подготовить билеты",
        subject: "Алгоритмы",
        deadline: null,
        is_personal: true,
        created_by_id: "student-1",
      }),
    );

    const { unmount: unmountStudent } = render(<HomeworkBoard />, { wrapper: UserProvider });
    const addBtn = await screen.findByRole("button", { name: "Добавить задачу" });
    await user.click(addBtn);

    const personalCheckbox = screen.getByLabelText("Личная задача (только для меня)");
    expect(personalCheckbox).toBeChecked();
    expect(personalCheckbox).toBeDisabled();

    await user.click(screen.getByLabelText("Без дедлайна"));
    await user.type(screen.getByLabelText("Предмет"), "Алгоритмы");
    await user.type(screen.getByLabelText("Описание задания"), "Подготовить билеты");
    await user.click(screen.getByRole("button", { name: "Сохранить ДЗ" }));

    await waitFor(() =>
      expect(mockedApi.createHomework).toHaveBeenCalledWith(
        expect.objectContaining({
          description: "Подготовить билеты",
          subject: "Алгоритмы",
          is_personal: true,
          deadline: null,
        }),
      ),
    );
    expect(await screen.findByText("Подготовить билеты")).toBeInTheDocument();

    unmountStudent();
    mockedApi.getMe.mockResolvedValue(apiUser({ id: "curator-1", role: "curator" }));
    const { unmount } = render(<HomeworkBoard />, { wrapper: UserProvider });
    await waitFor(() => expect(mockedApi.getMe).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("button", { name: "Добавить задачу" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Добавить ДЗ" })).not.toBeInTheDocument();
    unmount();
  });

  it("lets a student author edit their own published group homework without flipping is_personal", async () => {
    const user = userEvent.setup();
    mockedApi.getMe.mockResolvedValue(apiUser({ id: "student-1", role: "student" }));
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-own-group",
        title: "Физика",
        subject: "Физика",
        description: "Старая задача",
        deadline: "2026-10-15T12:00:00Z",
        is_personal: false,
        status: "approved",
        created_by_id: "student-1",
      }),
    ]);
    mockedApi.updateHomework.mockResolvedValue(
      apiHomework({
        id: "hw-own-group",
        title: "Физика",
        subject: "Физика",
        description: "Обновлённая задача",
        deadline: "2026-10-15T12:00:00Z",
        is_personal: false,
        status: "approved",
        created_by_id: "student-1",
      }),
    );

    render(<HomeworkBoard />, { wrapper: UserProvider });
    await screen.findByText("Старая задача");
    await user.click(screen.getByRole("button", { name: "Редактировать" }));

    const personalCheckbox = screen.getByLabelText("Личная задача (только для меня)");
    expect(personalCheckbox).not.toBeChecked();
    expect(personalCheckbox).toBeDisabled();

    const desc = screen.getByLabelText("Описание задания");
    await user.clear(desc);
    await user.type(desc, "Обновлённая задача");
    await user.click(screen.getByRole("button", { name: "Сохранить изменения" }));

    await waitFor(() =>
      expect(mockedApi.updateHomework).toHaveBeenCalledWith(
        "hw-own-group",
        expect.objectContaining({
          description: "Обновлённая задача",
          is_personal: false,
        }),
      ),
    );
    expect(await screen.findByText("Обновлённая задача")).toBeInTheDocument();
  });

  it("shows recalled status badge and sends null schedule_pair_id when saving unbound/personal edit", async () => {
    const user = userEvent.setup();
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-recalled",
        title: "Физика",
        subject: "Физика",
        description: "Отозванная задача",
        deadline: null,
        is_personal: true,
        status: "recalled",
        schedule_pair_id: null,
        created_by_id: "me",
      }),
    ]);
    mockedApi.updateHomework.mockResolvedValue(
      apiHomework({
        id: "hw-recalled",
        title: "Физика",
        subject: "Физика",
        description: "Обновленная отозванная",
        deadline: null,
        is_personal: true,
        status: "recalled",
        schedule_pair_id: null,
        created_by_id: "me",
      }),
    );

    render(<HomeworkBoard />, { wrapper: UserProvider });
    expect(await screen.findByText("Отозвано")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Редактировать" }));
    const desc = screen.getByLabelText("Описание задания");
    await user.clear(desc);
    await user.type(desc, "Обновленная отозванная");
    await user.click(screen.getByRole("button", { name: "Сохранить изменения" }));

    await waitFor(() =>
      expect(mockedApi.updateHomework).toHaveBeenCalledWith(
        "hw-recalled",
        expect.objectContaining({
          description: "Обновленная отозванная",
          schedule_pair_id: null,
          is_personal: true,
        }),
      ),
    );
  });
});
