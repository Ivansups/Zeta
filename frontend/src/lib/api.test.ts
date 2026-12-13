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
    document.cookie = `${SESSION_MARKER}=; max-age=0; path=/`;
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
    document.cookie = `${SESSION_MARKER}=1; path=/`;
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
    document.cookie = `${SESSION_MARKER}=1; path=/`;
    window.history.replaceState({}, "", "/login");
    const fetchMock = jest.fn(() => Promise.resolve(mockResponse(401)));
    global.fetch = fetchMock as unknown as typeof fetch;
    const { api: freshApi } = await import("./api");

    await freshApi.getMe();
    await freshApi.getMe();
    await expect(freshApi.getHomeworks()).rejects.toThrow("Request failed with status 401");

    expect(refreshCalls(fetchMock)).toHaveLength(1);
  });

  it("shares one identity request between simultaneous callers", async () => {
    global.fetch = jest.fn(() =>
      Promise.resolve(mockResponse(200, { id: "user-1" })),
    ) as unknown as typeof fetch;
    const { api: freshApi } = await import("./api");

    await Promise.all([freshApi.getMe(), freshApi.getMe()]);

    const meCalls = (global.fetch as jest.Mock).mock.calls.filter(
      ([url]) => url === "/api/auth/me",
    );
    expect(meCalls).toHaveLength(1);
  });

  it("sets the session marker cookie via markSessionActive", async () => {
    const { markSessionActive } = await import("./api");
    markSessionActive();
    expect(document.cookie).toContain("zeta-session=1");
  });

  it("refreshes a restored session that never wrote a client-side marker", async () => {
    document.cookie = `${SESSION_MARKER}=1; path=/`;
    let meCalls = 0;
    global.fetch = jest.fn((url: string) => {
      if (url === "/api/auth/me") {
        meCalls += 1;
        return Promise.resolve(
          meCalls === 1 ? mockResponse(401) : mockResponse(200, { id: "user-1" }),
        );
      }
      return Promise.resolve(mockResponse(200));
    }) as unknown as typeof fetch;
    const { api: freshApi } = await import("./api");

    await expect(freshApi.getMe()).resolves.toEqual({ id: "user-1" });
    expect(window.localStorage.getItem("zeta-session")).toBeNull();
  });

  it("refreshes again when a later request gets 401 after a successful refresh", async () => {
    document.cookie = `${SESSION_MARKER}=1; path=/`;
    let hwCalls = 0;
    const fetchMock = jest.fn((url: string) => {
      if (url === "/api/homework") {
        hwCalls += 1;
        // Calls 1 & 3 return 401 (expired token), calls 2 & 4 succeed after refresh.
        return Promise.resolve(
          hwCalls === 1 || hwCalls === 3 ? mockResponse(401) : mockResponse(200, []),
        );
      }
      if (url === "/api/auth/refresh") {
        return Promise.resolve(mockResponse(200));
      }
      return Promise.reject(new Error(`Unhandled URL: ${url}`));
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    const { api: freshApi } = await import("./api");

    await expect(freshApi.getHomeworks()).resolves.toEqual([]);
    await expect(freshApi.getHomeworks()).resolves.toEqual([]);
    expect(refreshCalls(fetchMock)).toHaveLength(2);
  });
});
