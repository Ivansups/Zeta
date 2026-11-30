import { expect, test, waitForSessionRefresh } from "./fixtures";
import type { Page } from "@playwright/test";

/** Dev-login as a distinct Telegram id so the browser acts as a separate user. */
async function loginAsUser(page: Page, telegramId: number): Promise<void> {
  await page.goto("/login");
  const status = await page.evaluate(async (id) => {
    const res = await fetch("/api/auth/dev-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ telegram_id: id }),
    });
    return res.status;
  }, telegramId);
  expect(status).toBe(200);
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

/**
 * Runs in isolated browser contexts: creating a group bumps token_version on
 * the shared dev user and would invalidate the session used by other specs.
 */
test.describe("invite links", () => {
  test("a second user accepts an absolute invite link and appears in the group", async ({
    browser,
  }) => {
    const seed = Date.now() % 100_000_000;
    const elderId = 800_000_000 + seed;
    const studentId = 900_000_000 + seed;
    const groupName = `UI-INVITE-JOIN-${seed}`;

    const elderContext = await browser.newContext({ storageState: undefined });
    const studentContext = await browser.newContext({ storageState: undefined });
    try {
      const elderPage = await elderContext.newPage();
      await loginAsUser(elderPage, elderId);
      await createGroupViaUi(elderPage, groupName);

      await elderPage.goto("/admin");
      await elderPage.getByRole("tab", { name: "Приглашения" }).click();
      const panel = elderPage.locator("#invites-panel");
      await panel
        .getByRole("button", { name: /Создать (новую )?ссылку для подгруппы 1/ })
        .click();

      const input = panel.getByLabel("Ссылка для подгруппы 1");
      await expect(input).toBeVisible();
      const inviteUrl = await input.inputValue();
      const parsed = new URL(inviteUrl);
      const token =
        parsed.hostname === "t.me"
          ? (parsed.searchParams.get("start") ?? parsed.searchParams.get("startapp") ?? "").replace(/^invite_/, "")
          : (parsed.pathname.split("/").filter(Boolean).pop() ?? "");
      expect(token).not.toBe("");
      const webInviteUrl = `${new URL(elderPage.url()).origin}/invite/${token}`;

      const studentPage = await studentContext.newPage();
      await loginAsUser(studentPage, studentId);

      await studentPage.goto(webInviteUrl);
      await expect(
        studentPage.getByRole("heading", { name: groupName }),
      ).toBeVisible();
      await studentPage
        .getByRole("button", { name: "Присоединиться к группе" })
        .click();
      await expect(
        studentPage.getByText("Вы успешно вступили в группу!"),
      ).toBeVisible();
      await expect(
        studentPage.getByText(`Группа: «${groupName}» (подгруппа 1)`),
      ).toBeVisible();

      await elderPage.goto("/admin");
      await elderPage.getByRole("tab", { name: "Студенты" }).click();
      await expect(
        elderPage.getByRole("listitem", {
          name: `Тестовый пользователь ${studentId}`,
        }),
      ).toBeVisible();
    } finally {
      await elderContext.close();
      await studentContext.close();
    }
  });
});
