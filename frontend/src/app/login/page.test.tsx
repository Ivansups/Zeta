import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import LoginPage, { resolveLoginDestination } from "./page";

describe("LoginPage", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    delete window.onTelegramAuth;
    window.history.replaceState({}, "", "/login");
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("renders Telegram widget container and brand headers", () => {
    render(<LoginPage />);
    expect(screen.getByTestId("telegram-widget-container")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Всё важное к следующей паре" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Пароль не нужен. Мы получим только ваш публичный Telegram ID."),
    ).toBeInTheDocument();
  });

  it("displays invite banner when invite token is present in search params", () => {
    window.history.replaceState({}, "", "/login?invite=group_invite_xyz");
    render(<LoginPage />);
    expect(screen.getByText("Вход по приглашению в группу")).toBeInTheDocument();
  });

  it("handles successful Telegram widget authentication", async () => {
    const mockUserResponse = {
      user: {
        id: "123e4567-e89b-12d3-a456-426614174000",
        telegram_id: 99999,
        role: "student",
        display_name: "Иван Тестов",
      },
      access_token: "mock_jwt_token",
    };

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => mockUserResponse,
    } as Response);

    render(<LoginPage />);

    expect(window.onTelegramAuth).toBeDefined();

    await act(async () => {
      window.onTelegramAuth?.({
        id: 99999,
        first_name: "Иван",
        last_name: "Тестов",
        username: "testov",
        auth_date: Math.floor(Date.now() / 1000),
        hash: "mock_hash_value",
      });
    });

    expect(screen.getByRole("heading", { name: "Вы вошли" })).toBeInTheDocument();
    expect(
      screen.getByText(/Профиль Иван Тестов подтверждён/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Открыть расписание" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("returns to the invite page after login instead of applying it silently", async () => {
    window.history.replaceState({}, "", "/login?invite=group_invite_xyz");
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        user: { id: "dev-user", display_name: "Тестовый пользователь" },
        access_token: "token",
      }),
    } as Response);

    render(<LoginPage />);

    await act(async () => {
      window.onTelegramAuth?.({
        id: 99999,
        first_name: "Иван",
        auth_date: Math.floor(Date.now() / 1000),
        hash: "mock_hash_value",
      });
    });

    const requestInit = (global.fetch as jest.Mock).mock.calls[0][1] as RequestInit;
    expect(JSON.parse(requestInit.body as string)).not.toHaveProperty(
      "invite_token",
    );
    expect(
      screen.getByRole("link", { name: "Перейти к приглашению" }),
    ).toHaveAttribute("href", "/invite/group_invite_xyz");
  });

  it("displays error banner when authentication fails", async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      json: async () => ({ detail: "Подпись Telegram недействительна" }),
    } as Response);

    render(<LoginPage />);

    await act(async () => {
      window.onTelegramAuth?.({
        id: 99999,
        auth_date: Math.floor(Date.now() / 1000),
        hash: "invalid_hash",
      });
    });

    expect(
      screen.getByText("Подпись Telegram недействительна"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Попробовать снова" }),
    ).toBeInTheDocument();
  });

  it("hides the dev login button unless it is explicitly enabled", () => {
    delete process.env.NEXT_PUBLIC_ENABLE_DEV_LOGIN;
    render(<LoginPage />);

    expect(
      screen.queryByRole("button", { name: /Dev Login/i }),
    ).not.toBeInTheDocument();
  });

  it("signs in through the backend dev login endpoint when enabled", async () => {
    process.env.NEXT_PUBLIC_ENABLE_DEV_LOGIN = "true";
    const user = userEvent.setup();
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        user: { id: "dev-user", display_name: "Тестовый пользователь" },
        access_token: "dev_token",
      }),
    } as Response);

    render(<LoginPage />);
    await user.click(screen.getByRole("button", { name: /Dev Login/i }));

    expect(global.fetch).toHaveBeenCalledWith("/api/auth/dev-login", {
      method: "POST",
    });
    expect(
      await screen.findByRole("heading", { name: "Вы вошли" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Профиль Тестовый пользователь подтверждён/),
    ).toBeInTheDocument();
    delete process.env.NEXT_PUBLIC_ENABLE_DEV_LOGIN;
  });

  it("renders confirmed state inside centered .login-success container", async () => {
    process.env.NEXT_PUBLIC_ENABLE_DEV_LOGIN = "true";
    const user = userEvent.setup();
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        user: { id: "dev-user", display_name: "Иван Климов" },
        access_token: "dev_token",
      }),
    } as Response);

    const { container } = render(<LoginPage />);
    await user.click(screen.getByRole("button", { name: /Dev Login/i }));

    await screen.findByRole("heading", { name: "Вы вошли" });
    const successContainer = container.querySelector(".login-success");
    expect(successContainer).toBeInTheDocument();
    expect(successContainer?.querySelector(".login-icon.success")).toBeInTheDocument();
    expect(successContainer?.querySelector(".login-button")).toBeInTheDocument();
    delete process.env.NEXT_PUBLIC_ENABLE_DEV_LOGIN;
  });
});

describe("resolveLoginDestination", () => {
  it("returns to the page requested by the proxy", () => {
    expect(resolveLoginDestination(null, "/homework?tab=days")).toBe(
      "/homework?tab=days",
    );
  });

  it("prefers an invite link over the requested page", () => {
    expect(resolveLoginDestination("invite token", "/admin")).toBe(
      "/invite/invite%20token",
    );
  });

  it("ignores absolute redirects", () => {
    expect(resolveLoginDestination(null, "//evil.example")).toBe("/");
    expect(resolveLoginDestination(null, "https://evil.example")).toBe("/");
  });

  it("ignores backslash redirects that browsers normalize to another host", () => {
    expect(resolveLoginDestination(null, "/\\evil.example")).toBe("/");
  });
});
