import { expect, test } from "@playwright/test";

test.describe("settings", () => {
  test("shows the signed-in profile", async ({ page }) => {
    await page.goto("/settings");

    await expect(
      page.getByRole("heading", { name: "Настройки", level: 1 }),
    ).toBeVisible();
    // The name also appears in the sidebar, so scope the assertion to the page.
    await expect(
      page.getByRole("main").getByText("Тестовый пользователь"),
    ).toBeVisible();
  });

  test("toggles the dark theme on the document element", async ({ page }) => {
    await page.goto("/settings");

    await page.getByRole("button", { name: "Тёмная тема" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await page.getByRole("button", { name: "Светлая тема" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test("flips the notifications switch", async ({ page }) => {
    await page.goto("/settings");

    const toggle = page.getByRole("switch", { name: "Уведомления" });
    const before = await toggle.getAttribute("aria-checked");
    await toggle.click();
    await expect(toggle).not.toHaveAttribute("aria-checked", before ?? "");
  });
});
