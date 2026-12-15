import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  test(`un seul séparateur entre les filtres à ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/v2/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/config"))
        await route.fulfill({
          json: { oidcConfigUrl: "https://oidc.example.invalid/.well-known/openid-configuration", oidcClientId: "qa" },
        });
      else if (path.endsWith("/mdit-campaigns"))
        await route.fulfill({ json: { results: [{ id: "campaign-qa", year: 2026, label: "Campagne 2026" }], total: 1 } });
      else await route.fulfill({ json: { results: [], total: 0 } });
    });
    await page.goto("/tests/browser/fixtures/filterHelp.html");
    if (width === 390) await page.getByRole("button", { name: "Ouvrir les filtres" }).click();
    const panels = page.getByTestId("sidebar-filter").locator(".fr-accordion");
    const first = panels.first().getByRole("button").first();
    const second = panels.nth(1).getByRole("button").first();
    await expect(first).toHaveAttribute("aria-expanded", "false");
    async function checkBorders() {
      const shadows = await panels.evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node, "::before").boxShadow));
      expect(shadows.length).toBeGreaterThan(2);
      expect(shadows[0]).toContain("inset");
      for (const shadow of shadows.slice(1)) {
        expect(shadow).not.toContain("inset");
        expect(shadow).toContain("0px 1px 0px 0px");
      }
    }
    await checkBorders();
    for (const button of [first, second, first, second]) {
      const expanded = await button.getAttribute("aria-expanded");
      await button.press("Enter");
      await expect(button).toBeFocused();
      await expect(button).toHaveAttribute("aria-expanded", expanded === "true" ? "false" : "true");
      await checkBorders();
    }
  });
}
