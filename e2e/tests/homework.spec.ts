import { expect, test } from "./fixtures";

test.describe("homework board", () => {
  test("renders the kanban with timeline columns and backlog", async ({ page }) => {
    await page.goto("/homework");

    const board = page.getByRole("region", {
      name: "Канбан домашних заданий",
    });
    await expect(board).toBeVisible();

    for (const title of ["Просрочено", "Сегодня", "Завтра", "Позже", "Без срока"]) {
      await expect(
        board.getByRole("region", { name: title, exact: true }),
      ).toBeVisible();
    }
  });

  test("switches to the by-day calendar view", async ({ page }) => {
    await page.goto("/homework");

    await page.getByRole("button", { name: "По дням недели" }).click();

    await expect(
      page.getByRole("navigation", { name: "Навигация по неделям" }),
    ).toBeVisible();
    await expect(page.getByText("Текущая неделя")).toBeVisible();

    await page.getByRole("button", { name: "Предыдущая неделя" }).click();
    await expect(
      page.getByRole("button", { name: "Вернуться к текущей" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Вернуться к текущей" }).click();
    await expect(page.getByText("Текущая неделя")).toBeVisible();
  });

  test("filters by subgroup", async ({ page }) => {
    await page.goto("/homework");

    const subgroupGroup = page.getByRole("group", { name: "Подгруппа" });
    await subgroupGroup.getByRole("button", { name: "Подгруппа 2" }).click();
    await expect(
      subgroupGroup.getByRole("button", { name: "Подгруппа 2" }),
    ).toHaveClass(/is-active/);

    await subgroupGroup.getByRole("button", { name: "Все", exact: true }).click();
    await expect(page.getByText(/Актуальный список/)).toBeVisible();
  });
});
