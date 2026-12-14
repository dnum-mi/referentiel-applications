import type { Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { BASE_URL, login } from "./utils";

async function expectHeaderLink(page: Page, name: RegExp, icon: string) {
  const link = page.getByRole("banner").getByRole("link", { name });
  await expect(link).toBeVisible();
  await expect(link).toContainClass(icon);
  // Les pictogrammes DSFR sont fournis par la feuille de style, sans appel à Iconify.
  const mask = await link.evaluate((element) => getComputedStyle(element, "::before").maskImage);
  expect(mask).toMatch(/^url\(/);
}

function searchInput(page: Page) {
  return page.getByRole("banner").locator('input[type="search"]');
}

test.describe("App.vue — Guest navigation", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("should show main banner header", async ({ page }) => {
    await page.goto(`${BASE_URL}/`);
    await expect(page.getByRole("banner")).toBeVisible();
  });

  test("should hide main navigation for guest", async ({ page }) => {
    await page.goto(`${BASE_URL}/`);
    await expect(page.getByTestId("main-navigation")).toHaveCount(0);
  });

  test("should show Sign in link", async ({ page }) => {
    await page.goto(`${BASE_URL}/`);
    await expectHeaderLink(page, /Se connecter|Sign in/i, "fr-icon-lock-line");
  });

  test("should hide header search input for guest", async ({ page }) => {
    await page.goto(`${BASE_URL}/`);
    await expect(searchInput(page)).toHaveCount(0);
  });

  test("should show footer with links", async ({ page }) => {
    await page.goto(`${BASE_URL}/`);
    await expect(page.getByRole("banner")).toBeVisible();

    const footer = page.getByRole("contentinfo");
    await expect(footer).toBeVisible();

    const linkCount = await footer.getByRole("link").count();
    expect(linkCount).toBeGreaterThan(0);
  });
});

test.describe("App.vue — Authenticated navigation", () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test("shows the main navigation and admin shortcut after login", async ({ page }) => {
    await expectHeaderLink(page, /^Admin$/, "fr-icon-user-setting-line");
    await expect(page.getByTestId("main-navigation")).toBeVisible();
  });

  test("should profile link visible", async ({ page }) => {
    await expectHeaderLink(page, /Mon profil|Profile/i, "fr-icon-user-line");
  });

  test("should logout link visible", async ({ page }) => {
    await expectHeaderLink(page, /Déconnexion|Logout/i, "fr-icon-logout-box-r-line");
  });

  test("should saves authenticated storageState to file", async ({ page, browserName }) => {
    await expect(page.getByTestId("main-navigation")).toBeVisible();
    const out = resolve(process.cwd(), "frontend/storage/auth.json");
    await page.context().storageState({ path: out });
    expect(existsSync(out), `storageState not created for ${browserName}`).toBeTruthy();
  });
});
