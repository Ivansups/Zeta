import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { api } from "@/lib/api";
import { addDays, currentDayName, formatDayCaption, studyWeekParity } from "@/lib/week";

import { TelegramMiniApp } from "./telegram-mini-app";
import { apiPair, apiUser } from "@/lib/test-fixtures";

jest.mock("@/lib/api", () => ({
  markSessionActive: () => {
    document.cookie = "zeta-session=1; path=/";
  },
  api: {
    getWeekSchedule: jest.fn(),
    getHomeworks: jest.fn(),
    getMe: jest.fn(),
    createHomework: jest.fn(),
    updateHomework: jest.fn(),
    deleteHomework: jest.fn(),
    moderateHomework: jest.fn(),
    createSchedulePair: jest.fn(),
    updateSchedulePair: jest.fn(),
    deleteSchedulePair: jest.fn(),
  },
}));

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}));

const mockedApi = api as jest.Mocked<typeof api>;

type MockTelegramWebApp = {
  initData: string;
  platform?: string;
  ready: jest.Mock;
  expand: jest.Mock;
};

const AUTH_RESPONSE = {
  access_token: "mock_jwt_token",
  user: { display_name: "Иван Тестов" },
};

function installTelegramWebApp(
  initData = "query_id=AAH&user=%7B%7D&hash=deadbeef",
): MockTelegramWebApp {
  const webApp: MockTelegramWebApp = {
    initData,
    ready: jest.fn(),
    expand: jest.fn(),
  };
  window.Telegram = { WebApp: webApp };
  return webApp;
}

function mockAuthFetch(): jest.Mock {
  const fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => AUTH_RESPONSE,
  } as Response);
  global.fetch = fetchMock;
  return fetchMock;
}

function dayLabel(offset: number): string {
  const date = addDays(new Date(), offset);
  return formatDayCaption(date);
}

describe("TelegramMiniApp", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockedApi.getHomeworks.mockResolvedValue([]);
    const isSunday = new Date().getDay() === 0;
    const targetOffset = isSunday ? -1 : 1;
    mockedApi.getWeekSchedule.mockResolvedValue([
      apiPair({
        id: "pair-math",
        day_of_week: currentDayName(new Date()),
        subject: "Математический анализ",
      }),
      apiPair({
        id: "pair-discrete",
        day_of_week: currentDayName(addDays(new Date(), targetOffset)),
        subject: "Дискретная математика",
        pair_number: 2,
      }),
    ]);
  });

  afterEach(() => {
    delete window.Telegram;
    global.fetch = originalFetch;
    window.history.replaceState({}, "", "/");
    jest.clearAllMocks();
  });

  it("guides the user to open the app inside Telegram", async () => {
    render(<TelegramMiniApp />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /внутри Telegram/i,
    );
    expect(
      screen.queryByRole("heading", { name: "Расписание" }),
    ).not.toBeInTheDocument();
  });

  it("treats the SDK outside Telegram as missing", async () => {
    // telegram-web-app.js is loaded everywhere and reports `platform: "unknown"`
    // when the page is not opened from Telegram.
    window.Telegram = {
      WebApp: {
        initData: "",
        platform: "unknown",
        ready: jest.fn(),
        expand: jest.fn(),
      },
    };

    render(<TelegramMiniApp />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /внутри Telegram/i,
    );
  });

  it("authenticates automatically with Telegram initData", async () => {
    const webApp = installTelegramWebApp();
    const fetchMock = mockAuthFetch();

    render(<TelegramMiniApp />);

    expect(await screen.findByText("Иван Тестов")).toBeInTheDocument();
    expect(webApp.ready).toHaveBeenCalledTimes(1);
    expect(webApp.expand).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/telegram/webapp",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ init_data: webApp.initData }),
      }),
    );
    expect(
      screen.getByRole("heading", { name: "Расписание" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Математический анализ")).toBeInTheDocument();
  });

  it("accepts an invite passed by the bot deep link", async () => {
    window.history.replaceState({}, "", "/tg-app?invite=invite-123");
    const webApp = installTelegramWebApp();
    const fetchMock = mockAuthFetch();
    mockedApi.getMe.mockResolvedValue(
      apiUser({ group_name: "IU5-11B", subgroup_number: 1 }),
    );

    render(<TelegramMiniApp />);

    expect(
      await screen.findByText(/Вы вступили в группу «IU5-11B», подгруппа 1/),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/telegram/webapp",
      expect.objectContaining({
        body: JSON.stringify({
          init_data: webApp.initData,
          invite_token: "invite-123",
        }),
      }),
    );
  });

  it("switches days with the quick day buttons", async () => {
    installTelegramWebApp();
    mockAuthFetch();

    render(<TelegramMiniApp />);

    expect(await screen.findByText("Иван Тестов")).toBeInTheDocument();
    const isSunday = new Date().getDay() === 0;
    const targetOffset = isSunday ? -1 : 1;
    fireEvent.click(
      screen.getByRole("button", {
        name: `${currentDayName(addDays(new Date(), targetOffset))}, ${dayLabel(targetOffset)}`,
      }),
    );

    expect(screen.getByText("Дискретная математика")).toBeInTheDocument();
    expect(screen.queryByText("Математический анализ")).not.toBeInTheDocument();
  });

  it("switches days with horizontal swipes", async () => {
    installTelegramWebApp();
    mockAuthFetch();

    render(<TelegramMiniApp />);

    expect(await screen.findByText("Иван Тестов")).toBeInTheDocument();
    const panel = screen.getByTestId("tg-day-panel");
    const isSunday = new Date().getDay() === 0;

    if (isSunday) {
      fireEvent.touchStart(panel, { touches: [{ clientX: 60 }] });
      fireEvent.touchEnd(panel, { changedTouches: [{ clientX: 220 }] });
      expect(screen.getByText("Дискретная математика")).toBeInTheDocument();

      fireEvent.touchStart(panel, { touches: [{ clientX: 220 }] });
      fireEvent.touchEnd(panel, { changedTouches: [{ clientX: 60 }] });
      expect(screen.getByText("Математический анализ")).toBeInTheDocument();
    } else {
      fireEvent.touchStart(panel, { touches: [{ clientX: 220 }] });
      fireEvent.touchEnd(panel, { changedTouches: [{ clientX: 60 }] });
      expect(screen.getByText("Дискретная математика")).toBeInTheDocument();

      fireEvent.touchStart(panel, { touches: [{ clientX: 60 }] });
      fireEvent.touchEnd(panel, { changedTouches: [{ clientX: 220 }] });
      expect(screen.getByText("Математический анализ")).toBeInTheDocument();
    }
  });

  it("restores an existing session when Telegram sends no initData", async () => {
    installTelegramWebApp("");
    const fetchMock = mockAuthFetch();
    mockedApi.getMe.mockResolvedValue({
      id: "user-1",
      telegram_id: 1,
      role: "student",
      group_id: "group-1",
      group_name: "ИУ5-11Б",
      subgroup_number: 2,
      display_name: "Иван Тестов",
    });

    render(<TelegramMiniApp />);

    expect(
      await screen.findByRole("heading", { name: "Расписание" }),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/auth/telegram/webapp",
      expect.anything(),
    );
    expect(mockedApi.getWeekSchedule).toHaveBeenCalledWith({
      group_id: "group-1",
      subgroup: 2,
    });
  });

  it("opens the full homework of a pair in a modal", async () => {
    installTelegramWebApp();
    mockAuthFetch();
    mockedApi.getHomeworks.mockResolvedValue([
      {
        id: "hw-bound",
        group_id: "group-1",
        schedule_pair_id: "pair-math",
        title: "Домашнее задание",
        description: "Решить номера 12–18 из методички",
        subject: "Математический анализ",
        deadline: new Date().toISOString(),
        subgroup: null,
        is_personal: false,
        status: "approved",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ]);

    render(<TelegramMiniApp />);

    expect(await screen.findByText("Иван Тестов")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", {
        name: "Открыть задание Математический анализ",
      }),
    );

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText("Решить номера 12–18 из методички"),
    ).toBeInTheDocument();
  });

  it("does not guess a homework pair by subject and lists unbound tasks", async () => {
    installTelegramWebApp();
    mockAuthFetch();
    mockedApi.getHomeworks.mockResolvedValue([
      {
        id: "hw-unbound",
        group_id: "group-1",
        title: "Лаба 3",
        description: "Сдать отчёт №3",
        subject: "Математический анализ",
        deadline: new Date().toISOString(),
        is_personal: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ]);

    render(<TelegramMiniApp />);

    expect(await screen.findByText("Математический анализ")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Без привязки к паре" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Сдать отчёт №3")).toBeInTheDocument();
    expect(screen.getByText("Личное")).toBeInTheDocument();
  });

  it("shows the backend validation error and offers a retry", async () => {
    installTelegramWebApp();
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      json: async () => ({
        detail: "Telegram Mini App validation failed: data is expired",
      }),
    } as Response);

    render(<TelegramMiniApp />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /validation failed/i,
    );
    expect(
      screen.getByRole("button", { name: "Повторить" }),
    ).toBeInTheDocument();
  });

  it("reads invite token from tgWebAppStartParam query parameter", async () => {
    installTelegramWebApp();
    const fetchMock = mockAuthFetch();
    window.history.replaceState({}, "", "/tg-app?tgWebAppStartParam=invite_startparam_tok");

    render(<TelegramMiniApp />);

    expect(await screen.findByRole("heading", { name: "Расписание" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/telegram/webapp",
      expect.objectContaining({
        body: JSON.stringify({
          init_data: "query_id=AAH&user=%7B%7D&hash=deadbeef",
          invite_token: "startparam_tok",
        }),
      }),
    );
  });

  it("retries auth without invite_token when invite is invalid, keeping the app usable", async () => {
    installTelegramWebApp();
    window.history.replaceState({}, "", "/tg-app?invite=expired_tok");
    const fetchMock = jest.fn()
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ detail: "Срок действия ссылки истёк" }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => AUTH_RESPONSE,
      } as Response);
    global.fetch = fetchMock;

    render(<TelegramMiniApp />);

    expect(await screen.findByRole("heading", { name: "Расписание" })).toBeInTheDocument();
    expect(await screen.findByText(/Приглашение не применено/i)).toBeInTheDocument();

    // Close button dismisses notice
    const closeBtn = screen.getByRole("button", { name: "Закрыть уведомление" });
    fireEvent.click(closeBtn);
    expect(screen.queryByText(/Приглашение не применено/i)).not.toBeInTheDocument();
  });

  it("shows moderation status and rejection reason instead of treating rejected proposals as normal homework", async () => {
    installTelegramWebApp();
    mockAuthFetch();
    mockedApi.getHomeworks.mockResolvedValue([
      {
        id: "hw-rejected",
        group_id: "group-1",
        schedule_pair_id: "pair-1",
        title: "Предложение студента",
        description: "Сдать номера 1–5",
        subject: "Математический анализ",
        deadline: null,
        is_personal: true,
        status: "rejected",
        moderation_comment: "Задали другие номера",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: "hw-pending",
        group_id: "group-1",
        schedule_pair_id: "pair-1",
        title: "На проверку",
        description: "Выучить теоремы",
        subject: "Математический анализ",
        deadline: null,
        is_personal: true,
        status: "pending_approval",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ]);

    render(<TelegramMiniApp />);

    expect(await screen.findByText("Отклонено")).toBeInTheDocument();
    expect(screen.getByText(/Причина: Задали другие номера/)).toBeInTheDocument();
    expect(screen.getByText("На модерации")).toBeInTheDocument();
    expect(screen.queryByText("Домашнее задание")).not.toBeInTheDocument();
  });

  it("navigates across week boundaries when stepping past Sunday or Monday", async () => {
    installTelegramWebApp();
    mockAuthFetch();
    const user = userEvent.setup();

    render(<TelegramMiniApp />);
    await screen.findByRole("heading", { name: "Расписание" });

    const sundayBtn = screen.getByRole("button", { name: /^Воскресенье,/ });
    await user.click(sundayBtn);

    const nextBtn = screen.getByRole("button", { name: "Следующий день" });
    expect(nextBtn).not.toBeDisabled();
    await user.click(nextBtn);

    const nextMonday = addDays(new Date(), -((new Date().getDay() + 6) % 7) + 7);
    expect(
      screen.getByRole("button", { name: `Понедельник, ${formatDayCaption(nextMonday)}` }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("uses .tg-lessons and .tg-empty classes and shows lesson skeletons while loading", async () => {
    installTelegramWebApp();
    mockAuthFetch();
    let resolveSchedule!: (value: ReturnType<typeof apiPair>[]) => void;
    mockedApi.getWeekSchedule.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSchedule = resolve;
        }),
    );

    const { container } = render(<TelegramMiniApp />);
    expect(screen.getByTestId("tg-skeleton-lessons")).toBeInTheDocument();

    await waitFor(() => expect(resolveSchedule).toBeDefined());
    resolveSchedule([]);
    expect(await screen.findByText("На этот день занятий не запланировано")).toBeInTheDocument();
    expect(container.querySelector(".tg-lessons")).toBeInTheDocument();
    expect(container.querySelector(".tg-empty")).toBeInTheDocument();
    expect(container.querySelector(".tg-empty-state")).not.toBeInTheDocument();
    expect(container.querySelector(".cards-stack")).not.toBeInTheDocument();
  });

  it("shows the lessons of the displayed week parity and adds homework", async () => {
    installTelegramWebApp();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: "tok",
        user: { display_name: "Студент", role: "student", group_id: "group-1", subgroup_number: 1 },
      }),
    } as Response);
    const weekParity = studyWeekParity(new Date());
    mockedApi.getWeekSchedule.mockResolvedValue([
      apiPair({
        id: "pair-current",
        subject: "Текущая неделя",
        day_of_week: currentDayName(new Date()),
        week_parity: weekParity,
        subgroup: 2,
      }),
      apiPair({
        id: "pair-other",
        subject: "Другая неделя",
        day_of_week: currentDayName(new Date()),
        week_parity: weekParity === "numerator" ? "denominator" : "numerator",
        subgroup: 2,
      }),
    ]);
    mockedApi.createHomework.mockResolvedValue({
      id: "hw-1",
      group_id: "group-1",
      title: "Личная заметка",
      description: "Сделать лабораторную",
      is_personal: true,
      deadline: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    const user = userEvent.setup();
    render(<TelegramMiniApp />);

    await screen.findByRole("heading", { name: "Расписание" });

    await user.click(screen.getByRole("button", { name: "Подгруппа 2" }));
    expect(screen.getByText("Текущая неделя")).toBeInTheDocument();
    expect(screen.queryByText("Другая неделя")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Добавить ДЗ" }));
    await user.click(screen.getByLabelText("Без дедлайна"));
    await user.type(screen.getByLabelText("Описание задания"), "Сделать лабораторную");
    await user.click(screen.getByRole("button", { name: "Сохранить ДЗ" }));
    expect(mockedApi.createHomework).toHaveBeenCalled();
  });

  it("shows OnboardingCard when authenticated user has group_id: null", async () => {
    installTelegramWebApp();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: "tok",
        user: { display_name: "Новичок", role: "student", group_id: null },
      }),
    } as Response);

    render(<TelegramMiniApp />);
    expect(await screen.findByText(/Настройте учебную группу/i)).toBeInTheDocument();
  });

  it("allows elder to open pair editor and moderation modal", async () => {
    installTelegramWebApp();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: "tok",
        user: { display_name: "Староста", role: "elder", group_id: "group-1" },
      }),
    } as Response);
    mockedApi.getWeekSchedule.mockResolvedValue([
      apiPair({
        id: "pair-1",
        subject: "Алгоритмы",
        day_of_week: currentDayName(new Date()),
        week_parity: "both",
      }),
    ]);
    mockedApi.getHomeworks.mockResolvedValue([
      {
        id: "hw-pend",
        group_id: "group-1",
        schedule_pair_id: "pair-1",
        title: "ДЗ на проверку",
        description: "Решить 3 задачи",
        subject: "Алгоритмы",
        deadline: null,
        is_personal: false,
        status: "pending_approval",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ]);

    const user = userEvent.setup();
    render(<TelegramMiniApp />);

    await screen.findByText("Алгоритмы");
    expect(screen.getByRole("button", { name: "Добавить пару" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Проверить" }));
    expect(screen.getByRole("button", { name: /Одобрить/i })).toBeInTheDocument();
  });

  it("marks session active and shows failed invite notice even when group_id is null", async () => {
    window.history.replaceState({}, "", "/tg-app?invite=expired");
    installTelegramWebApp("init=1");
    let calls = 0;
    global.fetch = jest.fn().mockImplementation(async () => {
      calls += 1;
      if (calls === 1) {
        return {
          ok: false,
          status: 400,
          json: async () => ({ detail: "Приглашение истекло" }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          access_token: "tok",
          user: { display_name: "Новичок", role: "student", group_id: null },
        }),
      } as Response;
    });

    render(<TelegramMiniApp />);

    expect(
      await screen.findByText(/Приглашение не применено: Приглашение истекло/i),
    ).toBeInTheDocument();
    expect(document.cookie).toContain("zeta-session=1");
  });
});
