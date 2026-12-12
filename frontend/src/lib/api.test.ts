import { api } from "./api";

const SESSION_MARKER = "zeta-session";

function mockResponse(status: number, body: unknown = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  };
}

function refreshCalls(fetchMock: jest.Mock): string[] {
  return fetchMock.mock.calls
    .map(([url]) => url as string)
    .filter((url) => url === "/api/auth/refresh");
}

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

describe("api session refresh", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState({}, "", "/");
    jest.resetModules();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    window.history.replaceState({}, "", "/");
  });

  it("skips the refresh on an anonymous cold start without a session marker", async () => {
    const fetchMock = jest.fn((url: string) => {
      if (url === "/api/auth/me") {
        return Promise.resolve(mockResponse(401));
      }
      return Promise.reject(new Error(`Unhandled URL: ${url}`));
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    const { api: freshApi } = await import("./api");

    await expect(freshApi.getMe()).resolves.toBeNull();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/auth/me"]);
  });

  it("refreshes once and retries the request when the marker exists", async () => {
    window.localStorage.setItem(SESSION_MARKER, "1");
    let meCalls = 0;
    const fetchMock = jest.fn((url: string) => {
      if (url === "/api/auth/me") {
        meCalls += 1;
        return Promise.resolve(
          meCalls === 1 ? mockResponse(401) : mockResponse(200, { id: "user-1" }),
        );
      }
      if (url === "/api/auth/refresh") {
        return Promise.resolve(mockResponse(200));
      }
      return Promise.reject(new Error(`Unhandled URL: ${url}`));
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    const { api: freshApi } = await import("./api");

    await expect(freshApi.getMe()).resolves.toEqual({ id: "user-1" });
    expect(refreshCalls(fetchMock)).toHaveLength(1);
  });

  it("attempts the refresh only once per page load", async () => {
    window.localStorage.setItem(SESSION_MARKER, "1");
    window.history.replaceState({}, "", "/login");
    const fetchMock = jest.fn(() => Promise.resolve(mockResponse(401)));
    global.fetch = fetchMock as unknown as typeof fetch;
    const { api: freshApi } = await import("./api");

    await freshApi.getMe();
    await freshApi.getMe();
    await expect(freshApi.getHomeworks()).rejects.toThrow("Request failed with status 401");

    expect(refreshCalls(fetchMock)).toHaveLength(1);
  });

  it("forgets the session marker when the refresh is rejected", async () => {
    window.localStorage.setItem(SESSION_MARKER, "1");
    global.fetch = jest.fn(() =>
      Promise.resolve(mockResponse(401)),
    ) as unknown as typeof fetch;
    const { api: freshApi } = await import("./api");

    await freshApi.getMe();

    expect(window.localStorage.getItem(SESSION_MARKER)).toBeNull();
  });

  it("forgets the session marker on logout", async () => {
    window.localStorage.setItem(SESSION_MARKER, "1");
    global.fetch = jest.fn(() =>
      Promise.resolve(mockResponse(204)),
    ) as unknown as typeof fetch;
    const { api: freshApi } = await import("./api");

    await freshApi.logout();

    expect(window.localStorage.getItem(SESSION_MARKER)).toBeNull();
  });

  it("remembers the session after a successful identity call", async () => {
    global.fetch = jest.fn(() =>
      Promise.resolve(mockResponse(200, { id: "user-1" })),
    ) as unknown as typeof fetch;
    const { api: freshApi } = await import("./api");

    await freshApi.getMe();

    expect(window.localStorage.getItem(SESSION_MARKER)).toBe("1");
  });
});
