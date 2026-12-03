import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { api, redirectToLogin } from "@/lib/api";
import { apiPair, apiUser } from "@/lib/test-fixtures";
import { currentDayName } from "@/lib/week";

import Home from "./page";

jest.mock("@/lib/api", () => ({
  redirectToLogin: jest.fn(),
  api: {
    getMe: jest.fn(),
    getDaySchedule: jest.fn(),
    updateHomework: jest.fn(),
    deleteHomework: jest.fn(),
    parseHomework: jest.fn(),
    getWeekSchedule: jest.fn(),
    getHomeworks: jest.fn(),
    createHomework: jest.fn(),
  },
}));

const mockedApi = api as jest.Mocked<typeof api>;

describe("Home", () => {
  beforeEach(() => {
    mockedApi.getMe.mockResolvedValue(
      apiUser({ id: "me", role: "elder", display_name: "Данил Шелудько" }),
    );
    mockedApi.getWeekSchedule.mockResolvedValue([
      apiPair({
        id: "pair-math",
        pair_number: 1,
        subject: "Математический анализ",
        day_of_week: currentDayName(new Date()),
      }),
      apiPair({
        id: "pair-algorithms",
        pair_number: 2,
        subject: "Алгоритмы и структуры данных",
        subgroup: 2,
        day_of_week: currentDayName(new Date()),
      }),
    ]);
    mockedApi.getHomeworks.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("shows the schedule and switches subgroups", async () => {
    const user = userEvent.setup();

    render(<Home />);

    expect(
      await screen.findByRole("heading", { name: "Расписание" }),
    ).toBeInTheDocument();
    expect(
      (await screen.findAllByText("Математический анализ")).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("Алгоритмы и структуры данных")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Подгруппа 2" }));

    expect(
      (await screen.findAllByText("Алгоритмы и структуры данных")).length,
    ).toBeGreaterThan(0);
  });

  it("loads the profile once for the shell and the page", async () => {
    render(<Home />);

    await screen.findByRole("heading", { name: "Математический анализ" });

    expect(mockedApi.getMe).toHaveBeenCalledTimes(1);
  });

  it("sends an anonymous visitor to login and still shows the prompt", async () => {
    mockedApi.getMe.mockResolvedValue(null);

    render(<Home />);

    expect(
      (await screen.findAllByRole("link", { name: /Войти через Telegram/i })).length,
    ).toBeGreaterThan(0);
    await waitFor(() => expect(redirectToLogin).toHaveBeenCalled());
  });
});
