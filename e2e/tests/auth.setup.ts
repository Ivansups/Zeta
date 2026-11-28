import { mkdir } from "node:fs/promises";
import path from "node:path";

import { expect, test as setup } from "@playwright/test";

const STORAGE_STATE = path.join("playwright", ".auth", "user.json");

/**
 * Authenticate once through the dev-login proxy and persist the cookies so
 * every spec starts already signed in. Requires DEV_LOGIN_ENABLED=true on the
 * backend (see docs/testing-playbook.md).
 */
setup("authenticate via dev login", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: /Dev Login/i }).click();

  await page.waitForURL("/");
  await expect(page.getByRole("heading", { name: "Расписание", level: 1 })).toBeVisible();

  await mkdir(path.dirname(STORAGE_STATE), { recursive: true });
  await page.context().storageState({ path: STORAGE_STATE });
});
