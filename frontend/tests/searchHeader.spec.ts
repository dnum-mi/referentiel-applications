import { expect, test } from "@playwright/test";
import { gotoSearchPage } from "./utils";

test("le lien d’évitement place le focus dans la recherche sur ordinateur et mobile", async ({ page }) => {
  await gotoSearchPage(page);
  const search = page.locator("#app-search-shortcut");
  const skipLink = page.locator('a[href="#app-search-shortcut"]');
  const input = search.getByRole("combobox", { name: "Recherche d’une application" });
  await expect(input).toBeVisible();
  await expect(search).toHaveCount(1);
  await skipLink.press("Enter");
  await expect(input).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  const open = search.getByTestId("open-search-btn");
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
