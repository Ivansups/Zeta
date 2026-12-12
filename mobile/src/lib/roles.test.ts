import { canManageHomework } from "./roles";

describe("canManageHomework", () => {
  it("allows elders, helpers and admins", () => {
    expect(canManageHomework("elder")).toBe(true);
    expect(canManageHomework("helper")).toBe(true);
    expect(canManageHomework("admin")).toBe(true);
  });

  it("forbids students and curators", () => {
    expect(canManageHomework("student")).toBe(false);
    expect(canManageHomework("curator")).toBe(false);
  });
});
