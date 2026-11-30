import { api } from "./api";

describe("api.getMe", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns null on 401 and does not redirect anonymous user to /login", async () => {
    global.fetch = jest.fn().mockImplementation((url: string) => {
      if (url === "/api/auth/me") {
        return Promise.resolve({
          status: 401,
          ok: false,
          json: () => Promise.resolve({ detail: "Unauthorized" }),
        });
      }
      if (url === "/api/auth/refresh") {
        return Promise.resolve({
          status: 401,
          ok: false,
          json: () => Promise.resolve({ detail: "No refresh token" }),
        });
      }
      return Promise.reject(new Error(`Unhandled URL: ${url}`));
    });

    const user = await api.getMe();

    expect(user).toBeNull();
    expect(window.location.pathname).not.toBe("/login");
  });
});
