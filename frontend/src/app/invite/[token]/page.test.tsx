import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useParams, useRouter } from "next/navigation";

import { api, type ApiUser } from "@/lib/api";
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

const PREVIEW = {
  group_name: "IU5-11B",
  subgroup_number: 2,
  role: "student",
  expires_at: "2026-12-05T10:00:00Z",
};

describe("InvitePage", () => {
  const push = jest.fn();
  const replace = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockedParams.mockReturnValue({ token: "test-token-123" });
    mockedRouter.mockReturnValue({ push, replace });
    mockedApi.previewInvite.mockResolvedValue(PREVIEW);
  });

  it("shows the target group and sends anonymous users to login", async () => {
    mockedApi.getMe.mockResolvedValue(null);

    render(<InvitePage />);

    expect(await screen.findByText("IU5-11B")).toBeInTheDocument();
    expect(screen.getByText(/Подгруппа 2/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Войти и присоединиться" }),
    ).toHaveAttribute("href", "/login?invite=test-token-123");
    expect(mockedApi.joinGroup).not.toHaveBeenCalled();
  });

  it("joins only after an authenticated user confirms", async () => {
    const user = userEvent.setup();
    mockedApi.getMe.mockResolvedValue(apiUser({ id: "user-1", group_id: null }));
    mockedApi.joinGroup.mockResolvedValue(
      apiUser({
        id: "user-1",
        group_id: "group-1",
        group_name: "IU5-11B",
        subgroup_number: 2,
      }),
    );

    render(<InvitePage />);

    const confirm = await screen.findByRole("button", {
      name: "Присоединиться к группе",
    });
    expect(mockedApi.joinGroup).not.toHaveBeenCalled();

    await user.click(confirm);

    expect(
      await screen.findByText(/Вы успешно вступили в группу!/i),
    ).toBeInTheDocument();
    expect(mockedApi.joinGroup).toHaveBeenCalledWith("test-token-123");
  });

  it("shows a clear error for an expired or revoked invite", async () => {
    mockedApi.getMe.mockResolvedValue(null);
    mockedApi.previewInvite.mockRejectedValue(
      new Error("Срок действия ссылки-приглашения истёк"),
    );

    render(<InvitePage />);

    expect(
      await screen.findByText(/Срок действия ссылки-приглашения истёк/i),
    ).toBeInTheDocument();
  });

  it("surfaces the backend message when the user is in another group", async () => {
    const user = userEvent.setup();
    mockedApi.getMe.mockResolvedValue(apiUser({ id: "user-1", group_id: "g-old" }));
    mockedApi.joinGroup.mockRejectedValue(
      new Error("Вы уже состоите в другой группе. Сначала покиньте текущую группу."),
    );

    render(<InvitePage />);

    await user.click(
      await screen.findByRole("button", { name: "Присоединиться к группе" }),
    );

    expect(
      await screen.findByText(/Сначала покиньте текущую группу/i),
    ).toBeInTheDocument();
  });


  it("warns an elder that the link is their own student invite", async () => {
    mockedApi.getMe.mockResolvedValue(
      apiUser({
        id: "user-1",
        role: "elder",
        group_id: "group-1",
        group_name: "IU5-11B",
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

    expect(await screen.findByText("IU5-11B")).toBeInTheDocument();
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
