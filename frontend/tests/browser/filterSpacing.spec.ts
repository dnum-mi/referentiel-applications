import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  for (const withCampaign of [true, false]) {
    test(`espacements à ${width} px, campagne ${withCampaign ? "présente" : "absente"}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route("**/api/v2/**", async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith("/config"))
          return route.fulfill({
            json: { oidcConfigUrl: "https://oidc.example.invalid/.well-known/openid-configuration", oidcClientId: "qa" },
          });
        const results =
          withCampaign && path.endsWith("/mdit-campaigns")
            ? [{ id: "qa", year: 2026, label: "Campagne de collecte de la dette technique 2026" }]
            : [];
        await route.fulfill({ json: { results, total: results.length } });
      });
      await page.goto("/tests/browser/fixtures/filterHelp.html");
      if (width === 390) await page.getByRole("button", { name: "Ouvrir les filtres" }).click();
      const panels = page.locator(".filters-wrapper > .fr-accordion");
      await expect(panels.first()).toBeVisible();
      const portfolio = page.getByTestId("sidebar-accordion-portfolio");
      const button = portfolio.getByRole("button", { name: "Portefeuilles", exact: true });
      await expect(button).toBeVisible();
      expect((await button.boundingBox())!.y - (await portfolio.boundingBox())!.y).toBe(12);
      const reset = page.getByTestId("sidebar-reset-filters-button");
      const panelTop = () => portfolio.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
      const initialTop = await panelTop();
      await page.getByTestId("my-apps-filter-toggle-subscribed").locator("label").click();
      await expect(reset).toBeVisible();
      expect(await panelTop()).toBe(initialTop);
      await reset.click();
      await expect(reset).toHaveCount(0);
      expect(await panelTop()).toBe(initialTop);
      async function expectRegularGaps() {
        const gaps = await panels.evaluateAll((nodes) =>
          nodes.slice(1).map((node, i) => Math.round(node.getBoundingClientRect().top - nodes[i].getBoundingClientRect().bottom)),
        );
        expect(gaps.length).toBeGreaterThan(2);
        expect([...new Set(gaps)]).toEqual([12]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }
      await expectRegularGaps();
      for (const id of ["portfolio", "general", "organization", "hosting"]) {
        const panel = page.getByTestId(`sidebar-accordion-${id}`);
        await panel.locator(".fr-accordion__btn").click();
        await expect(panel.locator(".fr-collapse")).toHaveClass(/fr-collapse--expanded/);
      }
      await expect(page.getByTestId("time-millesime")).toHaveCount(withCampaign ? 1 : 0);
      await expectRegularGaps();
      for (const selector of [".filter-section", ".hosting-filters"]) {
        await expect(page.locator(selector).first()).toHaveCSS("row-gap", "16px");
      }
    });
  }
}
