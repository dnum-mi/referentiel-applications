import { test, expect } from "../fixtures/test";
import { ApplicationPage, SearchPage } from "../pom";

for (const width of [1440, 390]) {
  test(`Retour à la liste filtrée après consultation d’une fiche à ${width} px`, async ({
    page,
    data,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const prefix = `E2E-retour-${Date.now()}`;
    const ids: string[] = [];
    try {
      for (const suffix of ["A", "B"]) {
        const app = await data.createTestApplication(`${prefix}-${suffix}`);
        ids.push(app.id);
      }
      const search = new SearchPage(page);
      const fiche = new ApplicationPage(page);
      await search.open(
        new URLSearchParams({
          search: prefix,
          currentStatus__in: "under_construction",
          page: "1",
          pageSize: "1",
          sortBy: "label",
          order: "desc",
        }),
      );
      const expected = new URL(page.url());
      expect(await search.firstRowLabel()).toBe(`${prefix}-A`);
      await search.openFirstApplication();
      await fiche.expectLoaded();
      await fiche.returnToCatalogue(
        expected.pathname + expected.search,
        width === 1440,
      );
      expect(await search.firstRowLabel()).toBe(`${prefix}-A`);
      await page.goBack();
      await fiche.expectLoaded();
      await page.goForward();
      expect(await search.firstRowLabel()).toBe(`${prefix}-A`);
      await fiche.open(ids[0]);
      await fiche.returnToCatalogue("/recherche-application");
    } finally {
      for (const id of ids) await data.removeApplication(id);
    }
  });
}
