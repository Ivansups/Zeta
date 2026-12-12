import { render, screen } from "@testing-library/react";

import { api } from "@/lib/api";
import { apiUser } from "@/lib/test-fixtures";

import { AppShell, toShellUser } from "./app-shell";

jest.mock("@/lib/api", () => ({
  api: {
    getMe: jest.fn(),
  },
}));

const mockedApi = api as jest.Mocked<typeof api>;

describe("toShellUser", () => {
  it("shows the group and role in the profile badge", () => {
    const shellUser = toShellUser(
      apiUser({ role: "elder", group_name: "ФКН-241", subgroup_number: null }),
    );

    expect(shellUser.role).toBe("Староста");
    expect(shellUser.group).toBe("ФКН-241");
    expect(shellUser.badge).toBe("ФКН-241 · Староста");
  });

  it("prefers the subgroup over the student role in the badge", () => {
    const shellUser = toShellUser(
      apiUser({ role: "student", group_name: "ИУ5-11Б", subgroup_number: 1 }),
    );

    expect(shellUser.group).toBe("ИУ5-11Б");
    expect(shellUser.badge).toBe("ИУ5-11Б · Подгруппа 1");
  });

  it("labels the helper role as a deputy headman", () => {
    const shellUser = toShellUser(
      apiUser({ role: "helper", group_name: "ФКН-241", subgroup_number: null }),
    );

    expect(shellUser.role).toBe("Зам старосты");
    expect(shellUser.badge).toBe("ФКН-241 · Зам старосты");
  });

  it("falls back to the subgroup when the group name is missing", () => {
    const shellUser = toShellUser(apiUser({ subgroup_number: 2 }));

    expect(shellUser.group).toBe("Подгруппа 2");
    expect(shellUser.badge).toBe("Подгруппа 2");
  });
});

describe("AppShell profile", () => {
  beforeEach(() => {
    mockedApi.getMe.mockReset();
  });

  it("does not flash the login prompt while the profile is loading", () => {
    mockedApi.getMe.mockReturnValue(new Promise(() => {}));

    render(
      <AppShell active="schedule">
        <div>контент</div>
      </AppShell>,
    );

    expect(
      screen.queryByRole("link", { name: "Войти через Telegram" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("status", { name: "Загружаем профиль" }),
    ).toBeInTheDocument();
  });

  it("opens settings when the profile is clicked", async () => {
    mockedApi.getMe.mockResolvedValue(apiUser({ display_name: "Иван Климов" }));

    render(
      <AppShell active="schedule">
        <div>контент</div>
      </AppShell>,
    );

    const profileLink = await screen.findByRole("link", {
      name: "Профиль и настройки",
    });
    expect(profileLink).toHaveAttribute("href", "/settings");
    expect(
      screen.getByRole("link", { name: "Открыть настройки" }),
    ).toHaveAttribute("href", "/settings");
  });

  it("shows the login prompt when there is no session", async () => {
    mockedApi.getMe.mockResolvedValue(null);

    render(
      <AppShell active="schedule">
        <div>контент</div>
      </AppShell>,
    );

    expect(
      await screen.findAllByRole("link", { name: "Войти через Telegram" }),
    ).not.toHaveLength(0);
  });
});
