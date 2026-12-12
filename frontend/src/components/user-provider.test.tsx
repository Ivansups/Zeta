import { render, screen } from "@testing-library/react";

import { api } from "@/lib/api";
import { apiUser } from "@/lib/test-fixtures";

import { UserProvider, useUser } from "./user-provider";

jest.mock("@/lib/api", () => ({
  api: { getMe: jest.fn() },
}));

const mockedApi = api as jest.Mocked<typeof api>;

function ProfileName(): React.JSX.Element {
  const { user } = useUser();
  if (user === undefined) {
    return <span>loading</span>;
  }
  return <span>{user?.display_name ?? "anonymous"}</span>;
}

describe("UserProvider", () => {
  it("fetches the profile once and shares it with every consumer", async () => {
    mockedApi.getMe.mockResolvedValue(apiUser({ id: "me", display_name: "Данил" }));

    render(
      <UserProvider>
        <ProfileName />
        <ProfileName />
      </UserProvider>,
    );

    expect(await screen.findAllByText("Данил")).toHaveLength(2);
    expect(mockedApi.getMe).toHaveBeenCalledTimes(1);
  });

  it("skips initial fetch when autoFetch is false and reuses parent provider", async () => {
    mockedApi.getMe.mockClear();
    mockedApi.getMe.mockResolvedValue(apiUser({ id: "me", display_name: "Данил" }));

    render(
      <UserProvider autoFetch={false}>
        <UserProvider>
          <ProfileName />
        </UserProvider>
      </UserProvider>,
    );

    expect(screen.getByText("loading")).toBeInTheDocument();
    expect(mockedApi.getMe).not.toHaveBeenCalled();
  });
});
