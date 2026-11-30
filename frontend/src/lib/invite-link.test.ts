import { toAbsoluteInviteUrl, toBotInviteUrl, toMiniAppInviteUrl } from "./invite-link";

describe("toAbsoluteInviteUrl", () => {
  const origin = "https://zeta.example";

  it("prepends the origin to a backend-relative invite path", () => {
    expect(toAbsoluteInviteUrl("/invite/abc", origin)).toBe(
      "https://zeta.example/invite/abc",
    );
  });

  it("keeps an already absolute invite URL unchanged", () => {
    expect(toAbsoluteInviteUrl("https://other.example/invite/abc", origin)).toBe(
      "https://other.example/invite/abc",
    );
  });
});

describe("toBotInviteUrl", () => {
  it("builds a bot deep link from the web invite URL", () => {
    expect(
      toBotInviteUrl("https://zeta.example/invite/abc", "zeta_bot"),
    ).toBe("https://t.me/zeta_bot?start=invite_abc");
  });

  it("returns null when the bot username is not configured", () => {
    expect(toBotInviteUrl("https://zeta.example/invite/abc", "  ")).toBeNull();
  });

  it("returns null when the link has no token", () => {
    expect(toBotInviteUrl("https://zeta.example/", "zeta_bot")).toBeNull();
  });
});

describe("toMiniAppInviteUrl", () => {
  it("builds a direct Mini App deep link", () => {
    expect(
      toMiniAppInviteUrl("https://zeta.example/invite/abc", "zeta_bot", "app"),
    ).toBe("https://t.me/zeta_bot/app?startapp=invite_abc");
  });

  it("returns null without a Mini App short name", () => {
    expect(
      toMiniAppInviteUrl("https://zeta.example/invite/abc", "zeta_bot", ""),
    ).toBeNull();
  });
});


describe("invite-link hardening", () => {
  it("strips leading @ from bot username and mini app name", () => {
    expect(
      toBotInviteUrl("https://zeta.example/invite/abc", "@zeta_bot"),
    ).toBe("https://t.me/zeta_bot?start=invite_abc");

    expect(
      toMiniAppInviteUrl("https://zeta.example/invite/abc", "@zeta_bot", "@my_app"),
    ).toBe("https://t.me/zeta_bot/my_app?startapp=invite_abc");
  });

  it("handles relative invite paths", () => {
    expect(toBotInviteUrl("/invite/abc123", "zeta_bot")).toBe(
      "https://t.me/zeta_bot?start=invite_abc123",
    );
  });

  it("returns null for paths ending at /invite or /invite/ without token", () => {
    expect(toBotInviteUrl("https://zeta.example/invite", "zeta_bot")).toBeNull();
    expect(toBotInviteUrl("https://zeta.example/invite/", "zeta_bot")).toBeNull();
  });

  it("falls back gracefully in toAbsoluteInviteUrl on invalid origin", () => {
    expect(toAbsoluteInviteUrl("/invite/abc", "")).toBe("/invite/abc");
  });
});
