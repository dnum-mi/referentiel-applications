import { expect, test } from "@playwright/test";
import { login } from "./utils";

test("la recherche du bandeau garde son nom accessible au changement de largeur", async ({ page }) => {
  await login(page);
  const banner = page.getByRole("banner");
  const input = banner.getByRole("combobox", { name: "Recherche d’une application" });
  await expect(input).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const open = page.getByTestId("open-search-btn");
  await expect(open).toBeVisible();
  await expect(input).not.toBeVisible();
  await open.click();
  await expect(input).toBeFocused();
  await input.press("Escape");
  await expect(open).toBeFocused();
  await expect(input).not.toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(input).toBeVisible();
  await expect(open).not.toBeVisible();
});
