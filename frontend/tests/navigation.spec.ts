import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { BASE_URL, login } from "./utils";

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

  test("la connexion reste visible quand le bandeau passe en menu mobile", async ({ page }) => {
    await page.goto(`${BASE_URL}/`);
    await expect(page.getByTestId("home-title")).toBeVisible();
    const signIn = page.getByRole("link", { name: "Se connecter", exact: true });
    await expect(signIn).toHaveCount(1);
    await expect(page.getByRole("banner").getByRole("link", { name: "Se connecter" })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileSignIn = page.getByRole("main").getByRole("link", { name: "Se connecter" });
    await expect(mobileSignIn).toBeInViewport();
    await expect(signIn).toHaveCount(1);
    await mobileSignIn.press("Enter");
    await expect(page).toHaveURL(/\/realms\/.+\/protocol\/openid-connect\/auth/);
  });

  test("should hide application search and its skip link for guests", async ({ page }) => {
    await page.goto(`${BASE_URL}/`);
    await expect(page.getByRole("banner").getByRole("link", { name: /Se connecter|Sign in/i })).toBeVisible();
    await expect(page.locator("#app-search-shortcut")).toHaveCount(0);
    await expect(page.locator('a[href="#app-search-shortcut"]')).toHaveCount(0);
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

  test("should login shows main navigation", async ({ page }) => {
    await expect(page.getByTestId("main-navigation")).toBeVisible();
  });

  test("should profile link visible", async ({ page }) => {
    await expect(page.getByRole("banner").getByRole("link", { name: /Mon profil|Profile/i })).toBeVisible();
  });

  test("should logout link visible", async ({ page }) => {
    await expect(page.getByRole("banner").getByRole("link", { name: /Déconnexion|Logout/i })).toBeVisible();
  });

  test("should saves authenticated storageState to file", async ({ page, browserName }) => {
    await expect(page.getByTestId("main-navigation")).toBeVisible();
    const out = resolve(process.cwd(), "frontend/storage/auth.json");
    await page.context().storageState({ path: out });
    expect(existsSync(out), `storageState not created for ${browserName}`).toBeTruthy();
  });
});
