import { ApiClient } from "../fixtures/api-client";
import { expect, test } from "../fixtures/test";
import { SearchPage } from "../pom";

test("la recherche du catalogue couvre toutes les descriptions et se partage avec les filtres", async ({
  page,
  data,
}) => {
  void data;
  const api = await ApiClient.fromPage(page);
  const catalogue = new SearchPage(page);
  const word = "navettes" + crypto.randomUUID().replace(/[^a-f]/g, "");
  const name = "E2E-FULLTEXT-" + Date.now();
  const ids: string[] = [];
  let saved = false;
  try {
    for (let i = 0; i < 12; i++) {
      const label = name + (i % 2 === 0 ? "-Nord-" : "-Sud-") + i;
      const fixture = await api.createApplication({
        label,
        shortName: label,
        description: "Transport par " + word,
        tags: [],
        status: {
          status: "in_production",
          statusDate: new Date().toISOString(),
        },
      });
      if (!fixture)
        throw new Error("Création de la fiche de recherche impossible");
      ids.push(fixture.id);
    }
    // L’index est rafraîchi de façon asynchrone après les créations.
    await expect
      .poll(async () => (await api.applications("q=" + word))?.total, {
        timeout: 15000,
      })
      .toBe(12);
    await catalogue.open();
    await catalogue.submitFullTextSearch(word, 8);
    await expect.poll(() => catalogue.totalCount()).toBe(12);
    await expect(page.getByTestId("application-table")).toContainText(
      "Transport par " + word,
    );
    await catalogue.setPageSize("5");
    await catalogue.goToNextPage();
    await expect.poll(() => catalogue.rowCount()).toBe(5);
    await catalogue.searchByLabel(name + "-Nord");
    await expect.poll(() => catalogue.totalCount()).toBe(6);
    await catalogue.expectSearchApplied(name + "-Nord");
    await expect(page).toHaveURL(new RegExp("[?&]q=" + word + "(&|$)"));
    await catalogue.reload();
    await expect.poll(() => catalogue.totalCount()).toBe(6);
    await expect(page.locator("#app-search")).toHaveValue(word);
    await catalogue.saveSelection(name);
    saved = true;
    // Le préfixe conserve les suggestions mais ne correspond à aucun mot entier.
    await catalogue.submitFullTextSearch(word.slice(0, -4), 8);
    await expect.poll(() => catalogue.totalCount()).toBe(0);
    await catalogue.expectSearchApplied(name + "-Nord");
    await catalogue.restoreSelection(name);
    await expect(page.locator("#app-search")).toHaveValue(word);
    await expect.poll(() => catalogue.totalCount()).toBe(6);
    await catalogue.expectSearchApplied(name + "-Nord");
    await expect(page).toHaveURL(new RegExp("[?&]q=" + word + "(&|$)"));
    const input = page.locator("#app-search");
    await input.fill("");
    await input.press("Enter");
    await expect(page).not.toHaveURL(/[?&]q=/);
    await expect(input).toHaveAttribute("aria-expanded", "false");
    await catalogue.expectSearchApplied(name + "-Nord");
    await expect.poll(() => catalogue.totalCount()).toBe(6);
    await page.goBack();
    await expect(input).toHaveValue(word);
    await expect(input).toHaveAttribute("aria-expanded", "false");
  } finally {
    try {
      if (saved) await catalogue.removeSelection(name);
    } finally {
      for (const id of ids)
        expect.soft(await api.deleteApplication(id)).toBe(true);
    }
  }
});
