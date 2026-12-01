import { expect, test } from "./fixtures";

/**
 * The dev-login fixture user is seeded as a bootstrap admin
 * (ADMIN_TELEGRAM_IDS), so the panel opens on the admin-only "Все группы"
 * tab. Assertions here must not assume a group-less student.
 */
test.describe("admin panel", () => {
  test("opens the admin group tab for the bootstrap admin", async ({ page }) => {
    await page.goto("/admin");

    await expect(
      page.getByRole("heading", { name: "Управление группой", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("tab", { name: "Все группы" }),
    ).toHaveAttribute("aria-selected", "true");
    // The panel shows either the group list heading or, on an empty database,
    // the "no groups yet" copy. Both mean the admin tab rendered its content.
    await expect(
      page
        .getByRole("tabpanel", { name: "Все группы" })
        .getByRole("paragraph")
        .first(),
    ).toBeVisible();
  });

  test("switches between the available tabs", async ({ page }) => {
    await page.goto("/admin");
    await expect(page.getByRole("tab", { name: "Все группы" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Создать группу" })).toBeVisible();

    await page.getByRole("tab", { name: "Студенты" }).click();
    await expect(
      page.getByRole("tab", { name: "Студенты" }),
    ).toHaveAttribute("aria-selected", "true");

    await page.getByRole("tab", { name: "Приглашения" }).click();
    await expect(
      page.getByRole("tab", { name: "Приглашения" }),
    ).toHaveAttribute("aria-selected", "true");
  });
});
