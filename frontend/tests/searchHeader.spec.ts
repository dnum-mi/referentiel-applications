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

test("dans Applications, la FAQ rend le focus et une suggestion ouvre la fiche", async ({ page }) => {
  await gotoSearchPage(page);
  const first = page.getByTestId("application-table").locator("tbody tr a").first();
  const label = (await first.innerText()).trim();
  const href = await first.evaluate((link: HTMLAnchorElement) => link.href);

  const faq = page.getByRole("button", { name: "Questions fréquentes" });
  await faq.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Questions fréquentes" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Comment retrouver une application ?")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(faq).toBeFocused();

  const input = page.getByRole("main").getByRole("combobox", { name: "Recherche d’une application" });
  await input.fill(label);
  await page.getByRole("option").filter({ hasText: label }).first().click();
  await expect(page).toHaveURL(href);
});

test("sur mobile, la recherche du catalogue ouvre la liste filtrée par mots entiers", async ({ page }) => {
  await gotoSearchPage(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("open-search-btn").click();
  const input = page.getByRole("combobox", { name: "Recherche d’une application" });
  await input.fill("gestion");
  await input.press("Enter");
  await expect(page).toHaveURL(/\/recherche-application\?q=gestion$/);
  await expect(page.getByTestId("open-search-btn")).toContainText("gestion");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
