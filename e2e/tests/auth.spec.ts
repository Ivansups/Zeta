import { expect, test } from "@playwright/test";

test.describe("authentication", () => {
  test("unknown visitor is redirected to /login", async ({ browser }) => {
    const context = await browser.newContext({ storageState: undefined });
    const page = await context.newPage();

    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
    await expect(
      page.getByRole("button", { name: /Dev Login/i }),
    ).toBeVisible();

    await context.close();
  });

  test("authenticated session renders the app shell", async ({ page }) => {
    await page.goto("/");

    await expect(
      page.getByRole("complementary", { name: "Основная навигация" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Расписание", level: 1 }),
    ).toBeVisible();
    await expect(page.getByText("Тестовый пользователь")).toBeVisible();
  });

  test("session survives a full page reload", async ({ page }) => {
    await page.goto("/");
    await page.reload();

    await expect(page).not.toHaveURL(/\/login$/);
    await expect(page.getByText("Тестовый пользователь")).toBeVisible();
  });
});
