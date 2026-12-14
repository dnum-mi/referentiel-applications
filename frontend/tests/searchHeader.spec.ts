import { expect, test } from "@playwright/test";
import { gotoSearchPage, login } from "./utils";

test("le lien d’évitement place le focus dans la recherche sur ordinateur et mobile", async ({ page }) => {
  await gotoSearchPage(page);
  const search = page.locator("#app-search-shortcut");
  const skipLink = page.locator('a[href="#app-search-shortcut"]');
  const input = search.getByRole("combobox", { name: "Recherche d’une application" });
  await expect(input).toBeVisible();
  await expect(search).toHaveCount(1);
  await expect(input).toHaveAttribute("type", "search");
  await skipLink.press("Enter");
  await expect(input).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  const open = search.getByTestId("open-search-btn");
  await expect(open).toBeVisible();
  await expect(input).toBeHidden();
  await skipLink.press("Enter");
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("type", "search");
  await input.press("Escape");
  await expect(open).toBeFocused();
  await expect(input).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(input).toBeVisible();
  await expect(open).toBeHidden();
});

test("dans Applications, une suggestion de l’en-tête ouvre la fiche", async ({ page }) => {
  await gotoSearchPage(page);
  const first = page.getByTestId("application-table").locator("tbody tr a").first();
  const label = (await first.innerText()).trim();
  const href = await first.evaluate((link: HTMLAnchorElement) => link.href);

  await expect(page.getByRole("button", { name: "Questions fréquentes" })).toHaveCount(0);
  const input = page.getByRole("banner").getByRole("combobox", { name: "Recherche d’une application" });
  await input.fill(label);
  await page.getByRole("option").filter({ hasText: label }).first().click();
  await expect(page).toHaveURL(href);
});

test("sur mobile, la recherche du bandeau ouvre la liste filtrée depuis l’accueil", async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("open-search-btn").click();
  const input = page.getByRole("combobox", { name: "Recherche d’une application" });
  await expect(input).toBeFocused();
  await input.fill("gestion");
  await input.press("Enter");
  await expect(page).toHaveURL(/\/recherche-application\?q=gestion$/);
  await expect(page.getByTestId("open-search-btn")).toContainText("gestion");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Entrée ouvre uniquement la suggestion active de la barre DSFR", async ({ page }) => {
  await gotoSearchPage(page);
  const first = page.getByTestId("application-table").locator("tbody tr a").first();
  const label = (await first.innerText()).trim();
  const href = await first.evaluate((link: HTMLAnchorElement) => link.href);
  const input = page.getByRole("banner").getByRole("combobox", { name: "Recherche d’une application" });
  await input.fill(label);
  const option = page.getByRole("listbox", { name: "Applications proposées" }).getByRole("option").first();
  await expect(option).toContainText(label);
  await input.press("ArrowDown");
  await expect(option).toHaveAttribute("aria-selected", "true");
  await expect(input).toHaveAttribute("aria-activedescendant", (await option.getAttribute("id"))!);
  await input.press("Enter");
  await expect(page).toHaveURL(href);
  await page.goBack();
  await expect(page).toHaveURL(/\/recherche-application$/);
});

test("la loupe soumet les mots entiers même quand des suggestions sont ouvertes", async ({ page }) => {
  await gotoSearchPage(page);
  const first = page.getByTestId("application-table").locator("tbody tr a").first();
  const label = (await first.innerText()).trim();
  const search = page.getByRole("banner").getByRole("search");
  const input = search.getByRole("combobox");
  await input.fill(label);
  await expect(page.getByRole("listbox", { name: "Applications proposées" })).toBeVisible();
  await search.getByRole("button", { name: "Rechercher une application" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(label);
  await expect(input).toHaveValue(label);
  await expect(input).toHaveAttribute("aria-expanded", "false");
});
