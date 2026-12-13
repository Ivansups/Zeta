import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { api } from "@/lib/api";
import { localIsoDate } from "@/lib/dates";
import { apiHomework, apiPair, apiUser } from "@/lib/test-fixtures";
import {
  addDays,
  currentDayName,
  formatDayCaption,
  studyWeekParity,
  weekMonday,
} from "@/lib/week";

import { ScheduleDashboard } from "./schedule-dashboard";
import { UserProvider } from "./user-provider";

jest.mock("@/lib/api", () => ({
  api: {
    getMe: jest.fn(),
    getDaySchedule: jest.fn(),
    getWeekSchedule: jest.fn(),
    getHomeworks: jest.fn(),
    createHomework: jest.fn(),
    updateHomework: jest.fn(),
    deleteHomework: jest.fn(),
    parseHomework: jest.fn(),
    createSchedulePair: jest.fn(),
    updateSchedulePair: jest.fn(),
    deleteSchedulePair: jest.fn(),
    parseScheduleWorkbook: jest.fn(),
    importScheduleWorkbook: jest.fn(),
  },
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

const mockedApi = api as jest.Mocked<typeof api>;
const today = new Date();

beforeEach(() => {
  mockedApi.getMe.mockResolvedValue(
    apiUser({
      id: "me",
      role: "elder",
      display_name: "Данил Шелудько",
      group_id: "group-1",
    }),
  );
  mockedApi.getWeekSchedule.mockResolvedValue([
    apiPair({
      id: "22222222-2222-2222-2222-222222222222",
      pair_number: 1,
      subject: "Математический анализ",
      day_of_week: currentDayName(today),
    }),
    apiPair({
      id: "11111111-1111-1111-1111-111111111111",
      pair_number: 2,
      subject: "Английский язык",
      lesson_type: "прак",
      day_of_week: currentDayName(today),
    }),
  ]);
  mockedApi.getHomeworks.mockResolvedValue([
    apiHomework({
      id: "hw-math",
      schedule_pair_id: "22222222-2222-2222-2222-222222222222",
      lesson_date: localIsoDate(today),
      deadline: `${localIsoDate(today)}T23:59:00Z`,
      description: "Ряды",
    }),
  ]);
  mockedApi.createHomework.mockResolvedValue(apiHomework({ id: "hw-new" }));
  mockedApi.updateHomework.mockResolvedValue(apiHomework({ id: "hw-math" }));
  mockedApi.deleteHomework.mockResolvedValue(undefined);
  mockedApi.createSchedulePair.mockImplementation(async (data) =>
    apiPair({
      id: "pair-created-1",
      subject: data.subject,
      day_of_week: data.day_of_week,
      pair_number: data.pair_number,
      start_time: data.start_time,
      end_time: data.end_time,
      subgroup: data.subgroup,
      week_parity: data.week_parity,
    }),
  );
  mockedApi.updateSchedulePair.mockImplementation(async (id, data) =>
    apiPair({
      id,
      subject: data.subject || "Обновленный предмет",
      day_of_week: data.day_of_week || currentDayName(today),
      pair_number: data.pair_number || 1,
      start_time: data.start_time || "08:30",
      end_time: data.end_time || "10:05",
    }),
  );
  mockedApi.deleteSchedulePair.mockResolvedValue(undefined);
  mockedApi.parseScheduleWorkbook.mockResolvedValue({
    lessons: [],
    unresolved_cells: [],
    total_cells_processed: 0,
    regex_parsed_count: 0,
    llm_parsed_count: 0,
    unresolved_count: 0,
  });
  mockedApi.importScheduleWorkbook.mockResolvedValue({
    groups_processed: 1,
    pairs_saved: 5,
  });
  mockedApi.parseHomework.mockResolvedValue({
    subject: "Математический анализ",
    description: "Номера 12–18 к четвергу",
    deadline: "2026-10-22T12:00:00Z",
    subgroup: 1,
  });
});

afterEach(() => {
  jest.clearAllMocks();
  window.history.replaceState({}, "", "/");
  window.localStorage.clear();
});

function parityControl(): HTMLElement {
  return screen.getByRole("group", { name: "Неделя" });
}

describe("ScheduleDashboard", () => {
  it("starts the week and homework requests before the profile arrives", async () => {
    let resolveMe: (user: Awaited<ReturnType<typeof api.getMe>>) => void = () => {};
    mockedApi.getMe.mockReturnValue(
      new Promise((resolve) => {
        resolveMe = resolve;
      }),
    );

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await waitFor(() => {
      expect(mockedApi.getWeekSchedule).toHaveBeenCalledWith(
        {},
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(mockedApi.getHomeworks).toHaveBeenCalledWith(
        undefined,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    await act(async () => {
      resolveMe(apiUser({ id: "me", role: "elder", group_id: "group-1" }));
    });
  });

  it("renders schedule from the API and shows lessons without homework", async () => {
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const englishHeading = await screen.findByRole("heading", {
      name: "Английский язык",
    });
    const englishCard = englishHeading.closest("article")!;
    expect(
      within(englishCard).getByText("Домашнего задания пока нет"),
    ).toBeInTheDocument();
  });

  it("opens the full homework text in a modal", async () => {
    const user = userEvent.setup();
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const mathHeading = await screen.findByRole("heading", {
      name: "Математический анализ",
    });
    const mathCard = mathHeading.closest("article")!;

    await user.click(
      within(mathCard).getByRole("button", {
        name: "Открыть задание Математический анализ",
      }),
    );

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Ряды")).toBeInTheDocument();
  });

  it("creates homework from a lesson card and persists it through the API", async () => {
    const user = userEvent.setup();

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const englishHeading = await screen.findByRole("heading", {
      name: "Английский язык",
    });
    const englishCard = englishHeading.closest("article")!;

    await user.click(
      within(englishCard).getByRole("button", { name: /\+?\s*Добавить ДЗ/i }),
    );

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Пара" })).toHaveTextContent(
      "Английский язык",
    );

    await user.type(
      screen.getByLabelText("Описание задания"),
      "Подготовить топик про технологии",
    );
    await user.click(screen.getByRole("button", { name: "Сохранить ДЗ" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(
      within(englishCard).getByText("Подготовить топик про технологии"),
    ).toBeInTheDocument();
    expect(mockedApi.createHomework).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "Подготовить топик про технологии",
        subject: "Английский язык",
        schedule_pair_id: "11111111-1111-1111-1111-111111111111",
        lesson_date: localIsoDate(today),
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Задание для «Английский язык» сохранено",
    );
  });

  it("saves a personal task without binding it to the default lesson", async () => {
    const user = userEvent.setup();

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Английский язык" });
    await user.click(screen.getByRole("button", { name: "Добавить ДЗ" }));
    await user.click(screen.getByLabelText("Личная задача (только для меня)"));
    expect(screen.getByLabelText("Пара")).toBeDisabled();
    expect(screen.getByText("Личная задача не привязывается к паре")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Описание задания"), "Прочитать конспект");
    await user.click(screen.getByRole("button", { name: "Сохранить ДЗ" }));

    await waitFor(() => expect(mockedApi.createHomework).toHaveBeenCalled());
    const payload = mockedApi.createHomework.mock.calls[0][0];
    expect(payload).toMatchObject({
      description: "Прочитать конспект",
      is_personal: true,
    });
    expect(payload).not.toHaveProperty("schedule_pair_id");
  });

  it("does not let a personal backlog task shadow group homework", async () => {
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-group",
        schedule_pair_id: "22222222-2222-2222-2222-222222222222",
        lesson_date: localIsoDate(today),
        description: "Групповое задание",
        deadline: "2026-10-01T12:00:00Z",
      }),
      apiHomework({
        id: "hw-personal",
        schedule_pair_id: null,
        subject: "Математический анализ",
        description: "Личная задача",
        deadline: null,
        is_personal: true,
      }),
    ]);

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const mathHeading = await screen.findByRole("heading", {
      name: "Математический анализ",
    });
    const mathCard = mathHeading.closest("article")!;
    expect(within(mathCard).getByText("Групповое задание")).toBeInTheDocument();
    expect(within(mathCard).queryByText("Личная задача")).not.toBeInTheDocument();
  });

  it("updates existing homework through PATCH instead of creating a duplicate", async () => {
    const user = userEvent.setup();

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const mathHeading = await screen.findByRole("heading", {
      name: "Математический анализ",
    });
    const mathCard = mathHeading.closest("article")!;
    expect(within(mathCard).getByText("Ряды")).toBeInTheDocument();

    await user.click(within(mathCard).getByRole("button", { name: /Изменить/i }));
    await user.clear(screen.getByLabelText("Описание задания"));
    await user.type(screen.getByLabelText("Описание задания"), "Ряды и интегралы");
    await user.click(screen.getByRole("button", { name: "Сохранить изменения" }));

    await waitFor(() =>
      expect(mockedApi.updateHomework).toHaveBeenCalledWith(
        "hw-math",
        expect.objectContaining({ description: "Ряды и интегралы" }),
      ),
    );
    expect(mockedApi.createHomework).not.toHaveBeenCalled();
    expect(within(mathCard).getByText("Ряды и интегралы")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Задание для «Математический анализ» обновлено",
    );
  });

  it("deletes homework after explicit confirmation", async () => {
    const user = userEvent.setup();

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const mathHeading = await screen.findByRole("heading", {
      name: "Математический анализ",
    });
    const mathCard = mathHeading.closest("article")!;

    await user.click(within(mathCard).getByRole("button", { name: /Изменить/i }));
    await user.click(screen.getByRole("button", { name: "Удалить" }));

    // Item immediately hidden/removed from card
    await waitFor(() =>
      expect(
        within(mathCard).getByText("Домашнего задания пока нет"),
      ).toBeInTheDocument(),
    );

    // Undo toast is visible with close and undo buttons
    expect(screen.getByText(/Задание.*удалено/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Отменить" })).toBeInTheDocument();
    expect(document.querySelector(".toast-undo-ring")).toBeInTheDocument();

    // Closing the toast commits deletion immediately
    await user.click(screen.getByRole("button", { name: "Закрыть" }));
    await waitFor(() => expect(mockedApi.deleteHomework).toHaveBeenCalledWith("hw-math"));
  });

  it("allows undoing homework deletion from the undo toast", async () => {
    const user = userEvent.setup();
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const mathHeading = await screen.findByRole("heading", {
      name: "Математический анализ",
    });
    const mathCard = mathHeading.closest("article")!;

    await user.click(within(mathCard).getByRole("button", { name: /Изменить/i }));
    await user.click(screen.getByRole("button", { name: "Удалить" }));

    await waitFor(() =>
      expect(within(mathCard).getByText("Домашнего задания пока нет")).toBeInTheDocument(),
    );

    // Click "Отменить"
    await user.click(screen.getByRole("button", { name: "Отменить" }));

    // Homework is restored without calling deleteHomework
    expect(mockedApi.deleteHomework).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(within(mathCard).getByText("Ряды")).toBeInTheDocument(),
    );
  });

  it("keeps the editor open and shows the server error when saving fails", async () => {
    const user = userEvent.setup();
    mockedApi.createHomework.mockRejectedValueOnce(
      new Error("Only elder, helper or admin may create homework"),
    );

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const englishHeading = await screen.findByRole("heading", {
      name: "Английский язык",
    });
    const englishCard = englishHeading.closest("article")!;
    await user.click(
      within(englishCard).getByRole("button", { name: /\+?\s*Добавить ДЗ/i }),
    );
    await user.type(screen.getByLabelText("Описание задания"), "Черновик");
    await user.click(screen.getByRole("button", { name: "Сохранить ДЗ" }));

    expect(
      await screen.findByText("Only elder, helper or admin may create homework"),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      within(englishCard).getByText("Домашнего задания пока нет"),
    ).toBeInTheDocument();
  });

  it("parses free text through the inline AI button before saving", async () => {
    const user = userEvent.setup();

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Математический анализ" });
    await user.click(screen.getAllByRole("button", { name: /Добавить ДЗ/i })[0]);
    await user.type(
      screen.getByLabelText("Описание задания"),
      "по матану решить номера 12–18 к четвергу",
    );
    await user.click(screen.getByRole("button", { name: /Улучшить с AI/i }));

    expect(mockedApi.parseHomework).toHaveBeenCalledWith(
      "по матану решить номера 12–18 к четвергу",
    );
    expect(
      await screen.findByText(/Поля заполнены и текст улучшен AI/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Дата сдачи")).toHaveValue("2026-10-22");

    await user.click(
      screen.getByRole("button", { name: "Сохранить ДЗ" }),
    );

    await waitFor(() => expect(mockedApi.createHomework).toHaveBeenCalled());
  });

  it("hides homework management controls from students", async () => {
    mockedApi.getMe.mockResolvedValue(
      apiUser({ id: "me", role: "student", subgroup_number: 1 }),
    );

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Английский язык" });
    expect(
      screen.queryByRole("button", { name: /Добавить ДЗ/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Изменить/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Zeta AI/i })).not.toBeInTheDocument();
  });

  it("switches the visible day when a week strip day is clicked", async () => {
    const user = userEvent.setup();
    const otherDay = today.getDay() === 0 ? addDays(today, -1) : addDays(today, 1);
    mockedApi.getWeekSchedule.mockResolvedValue([
      apiPair({
        id: "33333333-3333-3333-3333-333333333333",
        subject: "История России",
        day_of_week: currentDayName(otherDay),
      }),
    ]);
    mockedApi.getHomeworks.mockResolvedValue([]);

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    expect(await screen.findByText("На этот день пар нет")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: `${currentDayName(otherDay)} ${otherDay.getDate()}`,
      }),
    );

    expect(
      await screen.findByRole("heading", { name: "История России" }),
    ).toBeInTheDocument();
  });

  it("defaults the parity filter to the current study week", async () => {
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Английский язык" });

    const expected = studyWeekParity(new Date());
    const active = within(parityControl()).getByRole("button", {
      name: expected === "numerator" ? "Числитель" : "Знаменатель",
    });
    expect(active).toHaveClass("is-active");
  });

  it("shows only the pairs of the parity of the selected date", async () => {
    mockedApi.getWeekSchedule.mockResolvedValue([
      apiPair({
        id: "pair-num",
        subject: "Числитель предмет",
        day_of_week: currentDayName(today),
        week_parity: "numerator",
      }),
      apiPair({
        id: "pair-den",
        subject: "Знаменатель предмет",
        day_of_week: currentDayName(today),
        week_parity: "denominator",
      }),
    ]);

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const numeratorWeek = studyWeekParity(today) === "numerator";
    expect(
      await screen.findByRole("heading", {
        name: numeratorWeek ? "Числитель предмет" : "Знаменатель предмет",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {
        name: numeratorWeek ? "Знаменатель предмет" : "Числитель предмет",
      }),
    ).not.toBeInTheDocument();
  });

  it("flips the parity when the shown week changes", async () => {
    const user = userEvent.setup();
    mockedApi.getWeekSchedule.mockResolvedValue([
      apiPair({
        id: "pair-num",
        subject: "Числитель предмет",
        day_of_week: currentDayName(today),
        week_parity: "numerator",
      }),
      apiPair({
        id: "pair-den",
        subject: "Знаменатель предмет",
        day_of_week: currentDayName(today),
        week_parity: "denominator",
      }),
    ]);

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const numeratorWeek = studyWeekParity(today) === "numerator";
    await screen.findByRole("heading", {
      name: numeratorWeek ? "Числитель предмет" : "Знаменатель предмет",
    });

    await user.click(screen.getByRole("button", { name: "Следующая неделя" }));

    expect(
      await screen.findByRole("heading", {
        name: numeratorWeek ? "Знаменатель предмет" : "Числитель предмет",
      }),
    ).toBeInTheDocument();
  });

  it("puts a homework only on the lesson date it was given for", async () => {
    const user = userEvent.setup();
    const monday = weekMonday(today);
    const tuesday = localIsoDate(addDays(monday, 1));
    mockedApi.getWeekSchedule.mockResolvedValue([
      apiPair({
        id: "pair-tue",
        subject: "Теория информации",
        day_of_week: "Вторник",
        pair_number: 1,
        lesson_type: "practice",
      }),
      apiPair({
        id: "pair-thu",
        subject: "Теория информации",
        day_of_week: "Четверг",
        pair_number: 3,
        lesson_type: "practice",
      }),
    ]);
    mockedApi.getHomeworks.mockResolvedValue([
      apiHomework({
        id: "hw-dated",
        subject: "Теория информации",
        schedule_pair_id: "pair-tue",
        lesson_date: tuesday,
        description: "Разобрать энтропию",
      }),
    ]);

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await user.click(
      await screen.findByRole("button", { name: `Вторник ${addDays(monday, 1).getDate()}` }),
    );
    const tuesdayCard = (
      await screen.findByRole("heading", { name: "Теория информации" })
    ).closest("article")!;
    expect(within(tuesdayCard).getByText("Разобрать энтропию")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: `Четверг ${addDays(monday, 3).getDate()}` }),
    );
    const thursdayCard = (
      await screen.findByRole("heading", { name: "Теория информации" })
    ).closest("article")!;
    expect(within(thursdayCard).queryByText("Разобрать энтропию")).not.toBeInTheDocument();
  });

  it("keeps the week grid and the strip on the same dates", async () => {
    const user = userEvent.setup();
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Английский язык" });
    await user.click(screen.getByRole("button", { name: "Неделя" }));

    const grid = screen.getByRole("region", { name: "Расписание на неделю" });
    const mondayColumn = within(grid).getByText("Понедельник").closest(".week-column")!;
    expect(
      within(mondayColumn as HTMLElement).getByText(String(weekMonday(today).getDate())),
    ).toBeInTheDocument();
  });

  it("pages whole weeks from the week view", async () => {
    const user = userEvent.setup();
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Английский язык" });
    await user.click(screen.getByRole("button", { name: "Неделя" }));
    await user.click(screen.getByRole("button", { name: "Следующая неделя" }));

    const nextMonday = addDays(weekMonday(today), 7);
    const grid = screen.getByRole("region", { name: "Расписание на неделю" });
    const mondayColumn = within(grid).getByText("Понедельник").closest(".week-column")!;
    expect(
      within(mondayColumn as HTMLElement).getByText(String(nextMonday.getDate())),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Вернуться к текущей" }));
    const backColumn = within(grid).getByText("Понедельник").closest(".week-column")!;
    expect(
      within(backColumn as HTMLElement).getByText(String(weekMonday(today).getDate())),
    ).toBeInTheDocument();
  });

  it("jumps to any date picked in the calendar", async () => {
    const picked = addDays(weekMonday(today), 14);
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Английский язык" });

    fireEvent.change(screen.getByLabelText("Дата"), {
      target: { value: localIsoDate(picked) },
    });

    expect(
      await screen.findByRole("heading", {
        name: `${currentDayName(picked)}, ${formatDayCaption(picked)}`,
      }),
    ).toBeInTheDocument();
  });

  it("labels a pair as a lecture when it is stored as one", async () => {
    mockedApi.getWeekSchedule.mockResolvedValue([
      apiPair({
        id: "pair-lecture",
        subject: "Теория информации",
        day_of_week: currentDayName(today),
        lesson_type: "lecture",
      }),
    ]);

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const card = (
      await screen.findByRole("heading", { name: "Теория информации" })
    ).closest("article")!;
    expect(within(card).getByText("Лекция")).toBeInTheDocument();
  });

  it("does not put a misleading dot under the week days", async () => {
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Английский язык" });

    const strip = screen.getByLabelText(/^Неделя \d+–\d+$/);
    expect(
      within(strip).queryByLabelText("Есть домашнее задание"),
    ).not.toBeInTheDocument();
  });

  it("focuses the lesson requested through the lesson query parameter", async () => {    window.history.replaceState(
      {},
      "",
      "/?lesson=22222222-2222-2222-2222-222222222222",
    );

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const mathHeading = await screen.findByRole("heading", {
      name: "Математический анализ",
    });
    await waitFor(() =>
      expect(mathHeading.closest("article")).toHaveAttribute("data-focused", "true"),
    );
  });

  it("opens the week of the date passed with the lesson link", async () => {
    const picked = addDays(today, 14);
    window.history.replaceState(
      {},
      "",
      `/?lesson=22222222-2222-2222-2222-222222222222&date=${localIsoDate(picked)}`,
    );

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    expect(
      await screen.findByRole("heading", {
        name: `${currentDayName(picked)}, ${formatDayCaption(picked)}`,
      }),
    ).toBeInTheDocument();
    const mathHeading = screen.getByRole("heading", {
      name: "Математический анализ",
    });
    await waitFor(() =>
      expect(mathHeading.closest("article")).toHaveAttribute("data-focused", "true"),
    );
  });

  it("shows an empty state when the group has no lessons", async () => {
    mockedApi.getWeekSchedule.mockResolvedValue([]);
    mockedApi.getHomeworks.mockResolvedValue([]);

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    expect(await screen.findByText("На этот день пар нет")).toBeInTheDocument();
    expect(screen.getByText("Дедлайнов пока нет")).toBeInTheDocument();
  });

  it("shows onboarding instead of the schedule when the user has no group", async () => {
    mockedApi.getMe.mockResolvedValue(
      apiUser({ id: "new-user", group_id: null, group_name: null }),
    );

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    expect(
      await screen.findByRole("heading", { name: "Настройте учебную группу" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Расписание" }),
    ).not.toBeInTheDocument();
  });

  it("opens pair editor and creates a new schedule pair through the API", async () => {
    const user = userEvent.setup();
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Английский язык" });

    // Open editor via header button
    const addPairBtn = screen.getByRole("button", { name: /Добавить пару в расписание/i });
    await user.click(addPairBtn);

    expect(await screen.findByText("Новая пара в расписании")).toBeInTheDocument();

    const subjectInput = screen.getByPlaceholderText("Например, Математический анализ");
    await user.type(subjectInput, "Теория вероятностей");

    const submitBtn = screen.getByRole("button", { name: "Добавить пару" });
    await user.click(submitBtn);

    await waitFor(() => {
      expect(mockedApi.createSchedulePair).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: "Теория вероятностей",
          group_id: "group-1",
        }),
      );
    });
  });

  it("edits an existing schedule pair via pencil button", async () => {
    const user = userEvent.setup();
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Английский язык" });

    const editBtn = screen.getByRole("button", {
      name: "Редактировать пару Английский язык",
    });
    await user.click(editBtn);

    expect(await screen.findByText("Редактировать пару")).toBeInTheDocument();

    const subjectInput = screen.getByPlaceholderText("Например, Математический анализ");
    await user.clear(subjectInput);
    await user.type(subjectInput, "Деловой английский");

    const saveBtn = screen.getByRole("button", { name: "Сохранить изменения" });
    await user.click(saveBtn);

    await waitFor(() => {
      expect(mockedApi.updateSchedulePair).toHaveBeenCalledWith(
        "11111111-1111-1111-1111-111111111111",
        expect.objectContaining({
          subject: "Деловой английский",
        }),
      );
    });
  });

  it("deletes a schedule pair from the pair edit modal", async () => {
    const user = userEvent.setup();
    jest.spyOn(window, "confirm").mockReturnValue(true);

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Английский язык" });

    expect(
      screen.queryByRole("button", { name: "Удалить пару Английский язык" }),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Редактировать пару Английский язык" }),
    );
    await user.click(screen.getByRole("button", { name: "Удалить" }));

    const closeToast = await screen.findByRole("button", { name: "Закрыть" });
    await user.click(closeToast);

    await waitFor(() => {
      expect(mockedApi.deleteSchedulePair).toHaveBeenCalledWith(
        "11111111-1111-1111-1111-111111111111",
      );
    });
  });

  it("commits two quick deletions exactly once each and clears the undo toast", async () => {
    jest.spyOn(window, "confirm").mockReturnValue(true);
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Английский язык" });

    jest.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: /Изменить/i }));
      fireEvent.click(screen.getByRole("button", { name: "Удалить" }));
      await act(async () => {});

      fireEvent.click(
        screen.getByRole("button", { name: "Редактировать пару Английский язык" }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Удалить" }));
      await act(async () => {});
      await act(async () => {
        jest.advanceTimersByTime(6000);
      });

      expect(mockedApi.deleteHomework).toHaveBeenCalledTimes(1);
      expect(mockedApi.deleteHomework).toHaveBeenCalledWith("hw-math");
      expect(mockedApi.deleteSchedulePair).toHaveBeenCalledTimes(1);
      expect(mockedApi.deleteSchedulePair).toHaveBeenCalledWith(
        "11111111-1111-1111-1111-111111111111",
      );
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it("restores a deleted item and reports an error when deletion fails", async () => {
    mockedApi.deleteHomework.mockRejectedValueOnce(new Error("Сеть недоступна"));

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const mathHeading = await screen.findByRole("heading", {
      name: "Математический анализ",
    });
    const mathCard = mathHeading.closest("article")!;

    jest.useFakeTimers();
    try {
      fireEvent.click(within(mathCard).getByRole("button", { name: /Изменить/i }));
      fireEvent.click(screen.getByRole("button", { name: "Удалить" }));
      await act(async () => {
        jest.advanceTimersByTime(6000);
      });

      expect(mockedApi.deleteHomework).toHaveBeenCalledWith("hw-math");
      expect(screen.getByText(/Не удалось удалить/)).toBeInTheDocument();
      expect(within(mathCard).getByText("Ряды")).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it("opens Excel import modal when import button is clicked", async () => {
    const user = userEvent.setup();
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findByRole("heading", { name: "Английский язык" });

    const importBtn = screen.getByRole("button", {
      name: "Импорт расписания из Excel",
    });
    await user.click(importBtn);

    expect(await screen.findByText("Загрузка из Excel (.xlsx)")).toBeInTheDocument();
  });

  it("lets students open personal task creation from the schedule header", async () => {
    const user = userEvent.setup();
    mockedApi.getMe.mockResolvedValue(
      apiUser({ id: "me", role: "student", subgroup_number: 1 }),
    );
    mockedApi.createHomework.mockResolvedValue(
      apiHomework({
        id: "hw-student-personal",
        title: "Личная заметка",
        description: "Повторить лекции",
        is_personal: true,
        deadline: null,
        created_by_id: "me",
      }),
    );

    render(<ScheduleDashboard />, { wrapper: UserProvider });

    const addTaskBtn = await screen.findByRole("button", { name: "Добавить задачу" });
    await user.click(addTaskBtn);

    const personalCheckbox = screen.getByLabelText("Личная задача (только для меня)");
    expect(personalCheckbox).toBeChecked();
    expect(personalCheckbox).toBeDisabled();

    await user.click(screen.getByLabelText("Без дедлайна"));
    await user.type(screen.getByLabelText("Описание задания"), "Повторить лекции");
    await user.click(screen.getByRole("button", { name: "Сохранить ДЗ" }));

    await waitFor(() =>
      expect(mockedApi.createHomework).toHaveBeenCalledWith(
        expect.objectContaining({
          description: "Повторить лекции",
          is_personal: true,
          deadline: null,
        }),
      ),
    );
    const payload = mockedApi.createHomework.mock.calls[0][0];
    expect(payload).not.toHaveProperty("schedule_pair_id");
  });

  it("navigates across week boundaries with prev/next day controls and resets to today", async () => {
    const user = userEvent.setup();
    render(<ScheduleDashboard />, { wrapper: UserProvider });

    await screen.findAllByText("Математический анализ");

    const sundayBtn = screen.getByRole("button", { name: /^Воскресенье / });
    await user.click(sundayBtn);

    const nextDayBtn = screen.getByRole("button", { name: "Следующий день" });
    await user.click(nextDayBtn);

    const nextWeekMonday = addDays(
      today,
      -((today.getDay() + 6) % 7) + 7,
    );
    expect(
      screen.getByRole("button", { name: `Понедельник ${nextWeekMonday.getDate()}` }),
    ).toHaveAttribute("aria-pressed", "true");

    const prevDayBtn = screen.getByRole("button", { name: "Предыдущий день" });
    await user.click(prevDayBtn);
    expect(
      screen.getByRole("button", { name: /^Воскресенье / }),
    ).toHaveAttribute("aria-pressed", "true");

    const todayBtn = screen.getByRole("button", { name: "Сегодня" });
    await user.click(todayBtn);
    expect(
      screen.getByRole("button", { name: new RegExp(`^${currentDayName(today)} `) }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});
