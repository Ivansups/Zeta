import { expect, test, waitForSessionRefresh } from "./fixtures";
import type { Locator, Page } from "@playwright/test";

/**
 * UI flows added by feat/integration-admin-schedule-hardening:
 * schedule pair editor, Excel import modal and the admin "Все группы" tab.
 *
 * Every test drives the app the way a human does: a UI dev-login, then a
 * group created through the admin form. Creating a group bumps token_version
 * on the backend (by design), so it must go through the frontend's request()
 * helper, which refreshes the session on 401. Calling the API directly with
 * page.request would leave the browser holding an invalidated token.
 */

async function loginViaUi(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByRole("button", { name: /Dev Login/i }).click();
  await page.waitForURL("/");
  await expect(
    page.getByRole("heading", { name: "Расписание", level: 1 }),
  ).toBeVisible();
}

async function createGroupViaUi(page: Page, name: string): Promise<void> {
  await page.goto("/admin");
  await page.getByRole("tab", { name: "Создать группу" }).click();

  await page.getByLabel("Название группы *").fill(name);
  await page.getByLabel("Факультет / Институт").fill("ФИТ");
  await page.getByLabel("Университет").fill("МГТУ");
  await page.getByRole("button", { name: "Зарегистрировать группу" }).click();

  await expect(
    page.getByRole("status").filter({ hasText: name }),
  ).toBeVisible();
  await waitForSessionRefresh(page);
}

async function selectDropdown(
  page: Page,
  dialog: Locator,
  label: string,
  option: string | RegExp,
): Promise<void> {
  await dialog.getByRole("combobox", { name: label }).click();
  await page
    .getByRole("listbox")
    .getByRole("option", { name: option, exact: typeof option === "string" })
    .click();
}

test.describe("schedule pair editor", () => {
  test("creates a pair and shows it in the week schedule", async ({ page }) => {
    await loginViaUi(page);
    const groupName = `UI-PAIR-${Date.now()}`;
    await createGroupViaUi(page, groupName);

    await page.goto("/");
    await expect(page.locator(".page-subtitle")).toContainText(groupName);

    await page.getByRole("button", { name: "Добавить пару в расписание" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Новая пара в расписании" }),
    ).toBeVisible();

    await selectDropdown(page, dialog, "День недели", "Среда");
    await selectDropdown(page, dialog, "Номер пары", /^Пара 3 /);
    await dialog.getByLabel("Предмет *").fill("UI Матанализ");
    await dialog.getByLabel("Аудитория / Корпус").fill("ауд. 500");
    await dialog.getByLabel("Примечания (через запятую)").fill("ДО, ВУЦ");
    await dialog.getByRole("button", { name: "Практика" }).click();
    await dialog.getByRole("button", { name: /Сохранить|Добавить/ }).click();

    await expect(page.getByRole("status")).toContainText("добавлена");
    await page.getByRole("button", { name: "Неделя", exact: true }).click();
    await expect(page.getByText("UI Матанализ").first()).toBeVisible();
  });

  test("edits an existing pair", async ({ page }) => {
    await loginViaUi(page);
    const groupName = `UI-EDIT-${Date.now()}`;
    await createGroupViaUi(page, groupName);

    await page.goto("/");
    await page.getByRole("button", { name: "Добавить пару в расписание" }).click();
    let dialog = page.getByRole("dialog");
    await selectDropdown(page, dialog, "День недели", "Вторник");
    await selectDropdown(page, dialog, "Номер пары", /^Пара 2 /);
    await dialog.getByLabel("Предмет *").fill("Старый предмет");
    await dialog.getByRole("button", { name: /Сохранить|Добавить/ }).click();
    await expect(page.getByRole("status")).toContainText("добавлена");

    await page.getByRole("button", { name: "Неделя", exact: true }).click();
    await page
      .getByRole("button", { name: "Редактировать пару Старый предмет" })
      .click();

    dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Редактировать пару" }),
    ).toBeVisible();
    await dialog.getByLabel("Предмет *").fill("Новый предмет");
    await dialog.getByRole("button", { name: /Сохранить/ }).click();

    await expect(page.getByRole("status")).toContainText("обновлена");
    await expect(page.getByText("Новый предмет").first()).toBeVisible();
  });
});

test.describe("schedule excel modal", () => {
  test("opens with a file picker and can be dismissed", async ({ page }) => {
    await loginViaUi(page);
    await createGroupViaUi(page, `UI-EXCEL-${Date.now()}`);
    await page.goto("/");

    await page.getByRole("button", { name: "Импорт расписания из Excel" }).click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Загрузка из Excel (.xlsx)" }),
    ).toBeVisible();
    await expect(dialog.locator('input[type="file"]')).toHaveAttribute(
      "accept",
      ".xlsx",
    );

    await dialog.getByRole("button", { name: "Закрыть" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

test.describe("admin all-groups tab", () => {
  test("selects a group and creates a student invite in its context", async ({
    page,
  }) => {
    await loginViaUi(page);
    const groupName = `UI-INVITE-${Date.now()}`;
    await createGroupViaUi(page, groupName);

    await page.goto("/admin");
    await expect(page.getByRole("tab", { name: "Все группы" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    const row = page
      .locator('[data-testid^="group-row-"]')
      .filter({ hasText: groupName });
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: `Выбрать группу ${groupName}` }).click();
    await expect(row.getByText("Активная группа")).toBeVisible();

    await page.getByRole("tab", { name: "Приглашения" }).click();
    const panel = page.locator("#invites-panel");
    await expect(panel.getByText(/Выберите группу во вкладке/)).toHaveCount(0);

    await panel.getByRole("button", { name: /Создать|ссылк/i }).first().click();
    await expect(page.getByRole("status")).toContainText("создана");

    // The creator sees the freshly minted link once (that is intended).
    // When NEXT_PUBLIC_TELEGRAM_BOT_USERNAME is set the primary value is the
    // bot deep link, otherwise the web URL. Both contain the token.
    await expect(panel.locator("input[readonly]")).toHaveValue(/invite/);
  });
});
