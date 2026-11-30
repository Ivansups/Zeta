import { toAbsoluteInviteUrl } from "./invite-link";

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
