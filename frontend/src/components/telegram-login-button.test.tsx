import { act, render } from "@testing-library/react";

import { TelegramLoginButton, type TelegramUser } from "./telegram-login-button";

const USER: TelegramUser = {
  id: 42,
  first_name: "Иван",
  auth_date: 1_700_000_000,
  hash: "hash",
};

describe("TelegramLoginButton", () => {
  afterEach(() => {
    delete window.onTelegramAuth;
    jest.restoreAllMocks();
  });

  it("keeps the same widget script when only the callback identity changes", () => {
    const { getByTestId, rerender } = render(
      <TelegramLoginButton botUsername="zeta_hometask_bot" onAuth={jest.fn()} />,
    );
    const container = getByTestId("telegram-widget-container");
    const script = container.querySelector("script");

    expect(script).not.toBeNull();

    rerender(
      <TelegramLoginButton botUsername="zeta_hometask_bot" onAuth={jest.fn()} />,
    );

    expect(container.querySelector("script")).toBe(script);
  });

  it("calls the latest handler without recreating the widget", () => {
    const first = jest.fn();
    const second = jest.fn();

    const { rerender } = render(
      <TelegramLoginButton botUsername="zeta_hometask_bot" onAuth={first} />,
    );
    rerender(
      <TelegramLoginButton botUsername="zeta_hometask_bot" onAuth={second} />,
    );

    act(() => {
      window.onTelegramAuth?.(USER);
    });

    expect(second).toHaveBeenCalledWith(USER);
    expect(first).not.toHaveBeenCalled();
  });
});
