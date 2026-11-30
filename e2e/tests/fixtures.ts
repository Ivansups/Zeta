import { test as base, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

/**
 * Every test starts with a fresh dev-login session.
 *
 * The suite used to share one storageState session, but creating a group bumps
 * `token_version` and invalidates the access token. Several contexts then raced
 * to rotate the same refresh token, and refresh-reuse detection killed the
 * family, logging out every later test. A per-test login gives each test its own
 * token family and removes that coupling.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /Dev Login/i }).click();
    await page.waitForURL("/");
    await use(page);
  },
});

/**
 * Group creation bumps `token_version`, so the access token is stale until the
 * app's request() helper rotates it. Navigating mid-refresh aborts that request
 * and the following page load falls back to the revoked token. Polling `/me`
 * (without refreshing) waits for the app to settle without creating a race.
 */
export async function waitForSessionRefresh(page: Page): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(async () => (await fetch("/api/auth/me")).status),
      { timeout: 10_000 },
    )
    .toBe(200);
}

export { expect };
