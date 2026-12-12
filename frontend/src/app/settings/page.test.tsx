import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Suspense } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";

import { api } from "@/lib/api";
import { apiUser } from "@/lib/test-fixtures";
import { resolveTheme } from "@/lib/theme";

import SettingsPage from "./page";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));

jest.mock("@/lib/api", () => ({
  api: {
    getMe: jest.fn(),
    leaveGroup: jest.fn(),
    logout: jest.fn(),
    updateGroupSettings: jest.fn(),
  },
}));

const mockedApi = api as jest.Mocked<typeof api>;

describe("SettingsPage - Group Settings", () => {
  beforeEach(() => {
    mockedApi.getMe.mockResolvedValue(
      apiUser({
        id: "user-1",
        role: "student",
        group_id: "group-101",
        group_name: "ИУ5-11Б",
        subgroup_number: 2,
        display_name: "Иван Иванов",
      }),
    );
    mockedApi.leaveGroup.mockResolvedValue(
      apiUser({
        id: "user-1",
        role: "student",
        group_id: null,
        group_name: null,
        subgroup_number: null,
        display_name: "Иван Иванов",
      }),
    );
    mockedApi.logout.mockResolvedValue();
  });

  afterEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it("displays group name, subgroup and role when user belongs to a group", async () => {
    render(<SettingsPage />);

    expect(await screen.findByText("ИУ5-11Б")).toBeInTheDocument();
    expect(screen.getByText("Студент · Подгруппа 2")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Покинуть группу" }),
    ).toBeInTheDocument();
  });

  it("opens confirmation modal and can cancel leaving the group", async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    const leaveButton = await screen.findByRole("button", {
      name: "Покинуть группу",
    });
    await user.click(leaveButton);

    expect(
      screen.getByRole("dialog", { name: "Покинуть группу" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Вы уверены, что хотите покинуть группу «ИУ5-11Б»?"),
    ).toBeInTheDocument();

    const cancelButton = screen.getByRole("button", { name: "Отмена" });
    await user.click(cancelButton);

    expect(
      screen.queryByRole("dialog", { name: "Покинуть группу" }),
    ).not.toBeInTheDocument();
    expect(mockedApi.leaveGroup).not.toHaveBeenCalled();
  });

  it("leaves group on confirmation, shows toast feedback and updates card to empty state", async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    await user.click(
      await screen.findByRole("button", { name: "Покинуть группу" }),
    );

    const confirmButtons = screen.getAllByRole("button", {
      name: "Покинуть группу",
    });
    // The button inside modal
    const confirmButton = confirmButtons[confirmButtons.length - 1];
    await user.click(confirmButton);

    expect(mockedApi.leaveGroup).toHaveBeenCalledTimes(1);

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Вы успешно покинули группу",
    );

    expect(
      await screen.findByText("Вы не состоите в учебной группе"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Создать группу" }),
    ).toHaveAttribute("href", "/admin");
  });

  it("displays error message in modal and toast if leaving group fails", async () => {
    mockedApi.leaveGroup.mockRejectedValueOnce(
      new Error("Вы староста группы. Назначьте нового старосту перед выходом."),
    );
    const user = userEvent.setup();
    render(<SettingsPage />);

    await user.click(
      await screen.findByRole("button", { name: "Покинуть группу" }),
    );

    const confirmButtons = screen.getAllByRole("button", {
      name: "Покинуть группу",
    });
    const confirmButton = confirmButtons[confirmButtons.length - 1];
    await user.click(confirmButton);

    expect(mockedApi.leaveGroup).toHaveBeenCalledTimes(1);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Вы староста группы. Назначьте нового старосту перед выходом.",
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Вы староста группы. Назначьте нового старосту перед выходом.",
    );
  });

  it("displays empty group card when user has no group", async () => {
    mockedApi.getMe.mockResolvedValue(
      apiUser({
        id: "user-2",
        role: "student",
        group_id: null,
        group_name: null,
      }),
    );

    render(<SettingsPage />);

    expect(
      await screen.findByText("Вы не состоите в учебной группе"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Создать группу" }),
    ).toHaveAttribute("href", "/admin");
  });

  it("calls api.logout when clicking on logout button", async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    const logoutButton = await screen.findByRole("button", {
      name: /Выйти из аккаунта/i,
    });
    await user.click(logoutButton);

    expect(mockedApi.logout).toHaveBeenCalledTimes(1);
  });

  it("elder can toggle group homework moderation setting", async () => {
    const user = userEvent.setup();
    mockedApi.getMe.mockResolvedValue(
      apiUser({
        id: "elder-1",
        role: "elder",
        group_id: "group-101",
        group_name: "ИУ5-11Б",
        group_require_homework_moderation: true,
      }),
    );
    mockedApi.updateGroupSettings.mockResolvedValue({
      id: "group-101",
      name: "ИУ5-11Б",
      require_homework_moderation: false,
      created_at: "2026-01-01",
    });

    render(<SettingsPage />);

    const toggle = await screen.findByRole("switch", {
      name: /Модерация заданий от студентов/i,
    });
    expect(toggle).toHaveClass("toggle", "is-active");
    expect(toggle).toHaveAttribute("aria-checked", "true");

    await user.click(toggle);

    expect(mockedApi.updateGroupSettings).toHaveBeenCalledWith("group-101", {
      require_homework_moderation: false,
    });
    expect(toggle).not.toHaveClass("is-active");
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  it("student does not see moderation toggle", async () => {
    mockedApi.getMe.mockResolvedValue(
      apiUser({
        id: "student-1",
        role: "student",
        group_id: "group-101",
        group_name: "ИУ5-11Б",
      }),
    );

    render(<SettingsPage />);

    await screen.findByText("ИУ5-11Б");
    expect(
      screen.queryByRole("switch", { name: /Модерация заданий от студентов/i }),
    ).not.toBeInTheDocument();
  });

  it("persists dark theme in localStorage and restores it after reload", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<SettingsPage />);

    await screen.findByText("ИУ5-11Б");
    await user.click(screen.getByRole("button", { name: "Тёмная тема" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem("zeta-theme")).toBe("dark");

    unmount();
    delete document.documentElement.dataset.theme;

    render(<SettingsPage />);
    await screen.findByText("ИУ5-11Б");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.getByRole("button", { name: "Тёмная тема" })).toHaveClass("is-active");
  });

  it("prefers localStorage over stale DOM data-theme attribute in resolveTheme", () => {
    window.localStorage.setItem("zeta-theme", "dark");
    document.documentElement.dataset.theme = "light";

    expect(resolveTheme()).toBe("dark");
  });

  it("keeps dark theme intact during SSR hydration inside Suspense", async () => {
    window.localStorage.setItem("zeta-theme", "dark");
    document.documentElement.dataset.theme = "dark";

    const ssrHtml = renderToString(
      <Suspense fallback={<div>loading</div>}>
        <SettingsPage />
      </Suspense>,
    );
    const container = document.createElement("div");
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);

    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(async () => {
        root = hydrateRoot(
          container,
          <Suspense fallback={<div>loading</div>}>
            <SettingsPage />
          </Suspense>,
        );
      });

      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(screen.getByRole("button", { name: "Тёмная тема" })).toHaveClass("is-active");
    } finally {
      await act(async () => {
        root?.unmount();
      });
      container.remove();
    }
  });
});
