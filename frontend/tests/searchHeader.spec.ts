import { expect, test } from "@playwright/test";
import { APPLICATION_SEARCH_PATH, BASE_URL, login } from "./utils";

test("la recherche et son lien d’évitement apparaissent uniquement dans le catalogue", async ({ page }) => {
  await login(page);
  const search = page.locator("#app-search-shortcut");
  const skipLink = page.locator('a[href="#app-search-shortcut"]');
  await expect(search).toHaveCount(0);
  await expect(skipLink).toHaveCount(0);

  await page.goto(`${BASE_URL}${APPLICATION_SEARCH_PATH}`);
  const results = page.locator("#application-results");
  const input = results.getByRole("combobox", { name: "Recherche d’une application" });
  await expect(input).toBeVisible();
  await expect(search).toHaveCount(1);
  await expect(page.getByRole("banner").locator("#app-search-shortcut")).toHaveCount(0);
  await skipLink.press("Enter");
  await expect(input).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  const open = results.getByTestId("open-search-btn");
  await expect(open).toBeVisible();
  await expect(input).toBeHidden();
  await skipLink.press("Enter");
  await expect(input).toBeFocused();
  await input.press("Escape");
  await expect(open).toBeFocused();
  await expect(input).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(input).toBeVisible();
  await expect(open).toBeHidden();
});
