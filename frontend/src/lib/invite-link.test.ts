import { toAbsoluteInviteUrl, toBotInviteUrl } from "./invite-link";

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

