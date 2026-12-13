import { expect, test } from "./fixtures";

test.describe("schedule dashboard", () => {
  test("renders filters and the week strip", async ({ page }) => {
    await page.goto("/");

    const toolbar = page.getByRole("region", { name: "Параметры расписания" });
    await expect(toolbar).toBeVisible();
    await expect(
      toolbar.getByRole("group", { name: "Период" }),
    ).toBeVisible();
    await expect(page.getByRole("group", { name: "Неделя" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Подгруппа" })).toBeVisible();

    await expect(page.getByRole("button", { name: /^Понедельник \d+$/ })).toBeVisible();
  });

  test("switches between day and week views", async ({ page }) => {
    await page.goto("/");

    await page.getByRole("button", { name: "Неделя", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Расписание на неделю" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "День", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Расписание на неделю" }),
    ).toHaveCount(0);
  });

  test("sidebar links reach every section", async ({ page }) => {
    await page.goto("/");

    const nav = page.getByRole("complementary", { name: "Основная навигация" });

    await nav.getByRole("link", { name: "Задания" }).click();
    await expect(page).toHaveURL(/\/homework$/);
    await expect(
      page.getByRole("heading", { name: "Домашние задания", level: 1 }),
    ).toBeVisible();

    await nav.getByRole("link", { name: "Управление" }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(
      page.getByRole("heading", { name: "Управление группой", level: 1 }),
    ).toBeVisible();

    await nav.getByRole("link", { name: "Настройки", exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(
      page.getByRole("heading", { name: "Настройки", level: 1 }),
    ).toBeVisible();
  });
});
