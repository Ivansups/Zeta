import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useParams, useRouter } from "next/navigation";

import { api, type ApiInvitePreview, type ApiUser } from "@/lib/api";
import { apiUser } from "@/lib/test-fixtures";

import InvitePage from "./page";

jest.mock("next/navigation", () => ({
  useParams: jest.fn(),
  useRouter: jest.fn(),
}));

jest.mock("@/lib/api", () => ({
  api: {
    getMe: jest.fn(),
    previewInvite: jest.fn(),
    joinGroup: jest.fn(),
  },
}));

const mockedParams = useParams as jest.Mock;
const mockedRouter = useRouter as jest.Mock;
const mockedApi = api as jest.Mocked<typeof api>;

function preview(overrides: Partial<ApiInvitePreview> = {}): ApiInvitePreview {
  return {
    group_id: "group-1",
    group_name: "ИУ5-11Б",
    subgroup_number: 2,
    role: "student",
    elder_name: "Иван Иванов",
    expires_at: "2026-12-05T10:00:00Z",
    ...overrides,
  };
}

describe("InvitePage", () => {
  const push = jest.fn();
  const replace = jest.fn();

  beforeEach(() => {
    mockedParams.mockReturnValue({ token: "test-token-123" });
    mockedRouter.mockReturnValue({ push, replace });
    mockedApi.previewInvite.mockResolvedValue(preview());
    mockedApi.getMe.mockResolvedValue(apiUser({ id: "user-1", group_id: null }));
    push.mockClear();
    replace.mockClear();
    jest.clearAllMocks();
  });

  it("shows a group preview without joining automatically", async () => {
    render(<InvitePage />);

    expect(await screen.findByRole("heading", { name: "ИУ5-11Б" })).toBeInTheDocument();
    expect(screen.getByText("Иван Иванов")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("Студент")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Присоединиться к группе/i }),
    ).toBeInTheDocument();
    expect(mockedApi.joinGroup).not.toHaveBeenCalled();
  });

  it("offers login for an unauthenticated visitor instead of joining", async () => {
    mockedApi.getMe.mockResolvedValue(null);

    render(<InvitePage />);

    expect(
      await screen.findByRole("link", { name: /Войти и присоединиться/i }),
    ).toHaveAttribute("href", "/login?invite=test-token-123");
    expect(
      screen.queryByRole("button", { name: /Присоединиться к группе/i }),
    ).not.toBeInTheDocument();
  });

  it("joins the group after explicit confirmation", async () => {
    const user = userEvent.setup();
    mockedApi.joinGroup.mockResolvedValue(
      apiUser({
        id: "user-1",
        group_id: "group-1",
        group_name: "ИУ5-11Б",
        subgroup_number: 2,
      }),
    );

    render(<InvitePage />);

    await user.click(
      await screen.findByRole("button", { name: /Присоединиться к группе/i }),
    );

    expect(
      await screen.findByText(/Вы успешно вступили в группу!/i),
    ).toBeInTheDocument();
    expect(mockedApi.joinGroup).toHaveBeenCalledWith("test-token-123");
  });

  it("reports that the user already belongs to this group", async () => {
    mockedApi.getMe.mockResolvedValue(
      apiUser({ id: "user-1", group_id: "group-1" }),
    );

    render(<InvitePage />);

    expect(
      await screen.findByText("Вы уже состоите в этой группе."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Присоединиться к группе/i }),
    ).not.toBeInTheDocument();
  });

  it("explains that another group must be left first", async () => {
    mockedApi.getMe.mockResolvedValue(
      apiUser({ id: "user-1", group_id: "group-2" }),
    );

    render(<InvitePage />);

    expect(
      await screen.findByText(/Вы уже состоите в другой группе/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Перейти в настройки" }),
    ).toHaveAttribute("href", "/settings");
    expect(
      screen.queryByRole("button", { name: /Присоединиться к группе/i }),
    ).not.toBeInTheDocument();
  });

  it("displays a clear error when the invite is revoked", async () => {
    mockedApi.previewInvite.mockRejectedValue(
      new Error("Ссылка-приглашение недействительна или отозвана"),
    );

    render(<InvitePage />);

    expect(
      await screen.findByText("Ссылка-приглашение недействительна или отозвана"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "На главную" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("keeps the preview and shows an error when joining fails", async () => {
    const user = userEvent.setup();
    mockedApi.joinGroup.mockRejectedValue(
      new Error("Вы уже состоите в другой группе. Сначала покиньте текущую группу."),
    );

    render(<InvitePage />);

    await user.click(
      await screen.findByRole("button", { name: /Присоединиться к группе/i }),
    );

    expect(
      await screen.findByText(/Вы уже состоите в другой группе/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "ИУ5-11Б" })).toBeInTheDocument();
  });

  it("warns an elder that the link is their own student invite", async () => {
    mockedApi.getMe.mockResolvedValue(
      apiUser({
        id: "user-1",
        role: "elder",
        group_id: "group-1",
        group_name: "ИУ5-11Б",
      }),
    );

    render(<InvitePage />);

    expect(
      await screen.findByText(/Вы уже староста этой группы/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "В панель управления" }),
    ).toHaveAttribute("href", "/");
    expect(
      screen.queryByRole("button", { name: "Присоединиться к группе" }),
    ).not.toBeInTheDocument();
  });

  it("strips invite_ prefix from token in route params", async () => {
    mockedParams.mockReturnValue({ token: "invite_stripped-token" });
    mockedApi.getMe.mockResolvedValue(null);

    render(<InvitePage />);

    expect(await screen.findByText("ИУ5-11Б")).toBeInTheDocument();
    expect(mockedApi.previewInvite).toHaveBeenCalledWith("stripped-token");
  });

  it("guards against duplicate in-flight join clicks", async () => {
    const user = userEvent.setup();
    mockedApi.getMe.mockResolvedValue(apiUser({ id: "user-1", group_id: null }));
    let resolveJoin: (val: ApiUser) => void = () => {};
    mockedApi.joinGroup.mockReturnValue(
      new Promise((resolve) => {
        resolveJoin = resolve;
      }),
    );

    render(<InvitePage />);

    const button = await screen.findByRole("button", {
      name: "Присоединиться к группе",
    });
    await user.click(button);
    await user.click(button);

    expect(mockedApi.joinGroup).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");

    resolveJoin(apiUser({ id: "user-1", group_id: "g-1" }));
    expect(
      await screen.findByText(/Вы успешно вступили в группу!/i),
    ).toBeInTheDocument();
  });
});
