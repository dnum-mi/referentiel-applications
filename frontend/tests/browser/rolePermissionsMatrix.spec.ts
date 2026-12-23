import { expect, test, type Locator } from "@playwright/test";
import { allFalsePermissions } from "../../src/components/admin/role-permissions.fixture";
import AxeBuilder from "@axe-core/playwright";

for (const width of [1440, 1280, 375]) {
  test(`prépare deux rôles au clavier, consulte l’aperçu et annule sans écriture (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const requests: string[] = [];
    const architect = { id: "archi", code: "LEGACY_a885e7e7aeff2b3a724e62b72ab303df", label: "Architecte Applicatif" };
    const permissions = { ...allFalsePermissions, HostingRead: true, HostingWrite: true };
    await page.route("**/api/v2/**", async (route) => {
      const { pathname } = new URL(route.request().url());
      requests.push(route.request().method() + " " + pathname);
      if (pathname.endsWith("/aa/inherited-permissions")) return route.fulfill({ json: { role: architect, permissions } });
      if (pathname.endsWith("/perms-matrix/history")) return route.fulfill({ json: [] });
      await route.fulfill({
        json: [
          {
            id: "ssi",
            code: "SSI",
            label: "Sécurité",
            actorTypes: [
              { id: "rssi", label: "RSSI" },
              { id: "csn", label: "CSN" },
            ],
            permissions: { ...allFalsePermissions, AppRead: true, ComplianceRead: true, ComplianceWrite: true, LinkWrite: true },
          },
          {
            ...architect,
            actorTypes: [{ id: "aa", label: "Architecte Applicatif", code: "AA" }],
            permissions,
          },
          { id: "moa", code: "MOA", label: "Maîtrise d’ouvrage", actorTypes: [], permissions: allFalsePermissions },
        ],
      });
    });
    const path = "/tests/browser/fixtures/rolePermissionsMatrix.html";
    await page.goto(path);
    const table = page.getByTestId("role-matrix-table");
    await expect(table.getByRole("row")).toHaveCount(4);
    await expect(page.getByTestId("actor-matrix-section")).toHaveCount(0);
    await expect(page.getByTestId("app-perms-table")).toHaveCount(0);
    for (const action of ["app-perms-reassign-actor-type-btn", "app-perms-create-actor-type-btn", "app-perms-history-btn"]) {
      const button = page.getByTestId(action);
      await expect(button).toBeVisible();
      const bounds = await button.boundingBox();
      expect(bounds!.y + bounds!.height).toBeLessThan((await table.boundingBox())!.y);
    }
    await expect(page.getByTestId("role-matrix-row-moa")).toContainText("Aucun type associé");
    const archi = page.getByTestId("role-matrix-row-archi");
    await expect(archi).not.toContainText("LEGACY_");
    await expect(archi.locator("strong")).toHaveText("Architecte Applicatif");
    await expect(archi.getByRole("listitem")).toHaveText("Architecte Applicatif (AA)");
    await expect(archi.getByRole("listitem")).toHaveCSS("list-style-type", "disc");
    const compliance = table.getByRole("combobox", { name: "Conformités, Sécurité (SSI)" });
    const hosting = table.getByRole("combobox", { name: "Hébergements, Architecte Applicatif" });
    const save = page.getByTestId("role-matrix-save");
    await expect(save).toBeDisabled();
    const legacy = page.getByTestId("role-matrix-ssi-Link");
    await expect(legacy.getByRole("combobox")).toHaveAccessibleDescription("Écriture seule (historique)");
    await expect(legacy.getByRole("combobox")).toHaveValue("");
    await expect(page.getByTestId("role-matrix-moa-App").getByRole("combobox")).toHaveValue("none");
    await expect(table.getByRole("combobox")).toHaveCount(30);
    const row = page.getByTestId("role-matrix-row-ssi");
    await expect(page.getByTestId("role-matrix-ssi-App").locator("option")).toHaveText(["Lecture", "Écriture"]);
    await row.getByRole("button").last().focus();
    for (const control of await row.getByRole("combobox").all()) {
      await page.keyboard.press("Tab");
      await expect(control).toBeFocused();
      expect(
        await control.evaluate((target) => {
          const rect = target.getBoundingClientRect();
          const y = rect.top + rect.height / 2;
          return (
            getComputedStyle(target).outlineStyle !== "none" &&
            [rect.left + 8, rect.right - 8].every((x) => target === document.elementFromPoint(x, y))
          );
        }),
      ).toBe(true);
    }
    const technology = page.getByTestId("role-matrix-ssi-Technology");
    const relation = page.getByTestId("role-matrix-ssi-Relation");
    const layout = () =>
      technology.evaluate((cell) => ({
        top: cell.getBoundingClientRect().top + window.scrollY,
        height: cell.getBoundingClientRect().height,
      }));
    const initial = await layout();
    const legacySelect = legacy.getByRole("combobox");
    const legacyTop = () => legacySelect.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    const top = await legacyTop();
    expect(top).toBeCloseTo(await compliance.evaluate((el) => el.getBoundingClientRect().top + window.scrollY), 0);
    await legacySelect.selectOption({ label: "Lecture" });
    expect(await legacyTop()).toBeCloseTo(top, 0);
    await page.getByTestId("role-matrix-cancel").click();
    await expect(legacySelect).toHaveValue("");
    expect(await legacyTop()).toBeCloseTo(top, 0);
    if (width === 1440) {
      expect(await table.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(await table.evaluate((el) => el.clientWidth));
    }
    for (const cell of [technology, relation]) {
      await cell.getByRole("combobox").selectOption({ label: "Écriture" });
      await expect(cell.getByRole("combobox")).toHaveValue("Write");
      expect(await layout()).toEqual(initial);
    }
    const reference = await compliance.boundingBox();
    for (const cell of [technology, relation]) {
      const select = await cell.getByRole("combobox").boundingBox();
      const badge = await cell.getByText("Modifié").boundingBox();
      expect(select!.y).toBeCloseTo(reference!.y, 0);
      expect(badge!.y).toBeGreaterThan(select!.y + select!.height);
      expect(badge!.x + badge!.width / 2).toBeCloseTo(select!.x + select!.width / 2, 0);
    }
    const report = table.getByRole("combobox", { name: "Signalements, Sécurité (SSI)" });
    await report.selectOption({ label: "Lecture et publication" });
    await expect(report).toHaveValue("ReadPost");
    await expect(page.getByTestId("role-matrix-ssi-Report")).toContainText("Modifié");
    expect(await layout()).toEqual(initial);
    await page.getByTestId("role-matrix-cancel").click();
    expect(await layout()).toEqual(initial);
    await expect(report).toHaveValue("none");
    for (const select of [compliance, hosting]) {
      await expect(select).toHaveValue("Write");
      await select.press("l");
      await expect(select).toHaveValue("Read");
      await expect(select).toBeFocused();
      await expect(select).toBeInViewport({ ratio: 1 });
    }
    await expect(table.getByText("Modifié", { exact: true })).toHaveCount(2);
    await expect(page.getByTestId("role-matrix-status")).toContainText("2 modifications en attente sur 2 rôles");
    await expect(legacy.getByText("Écriture seule (historique)", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const result = await new AxeBuilder({ page }).include('[data-testid="role-matrix"]').analyze();
    expect(result.violations.map((v) => v.id)).toEqual([]);
    const dialog = page.getByRole("dialog");
    async function closeWithEscape(trigger: Locator) {
      // Le DSFR déplace le focus de façon asynchrone à l’ouverture et à la fermeture.
      await expect(dialog.getByRole("button", { name: "Fermer", exact: true })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
    }

    const actor = archi.getByRole("button", { name: "Architecte Applicatif (AA)", exact: true });
    await actor.press("Enter");
    await expect(dialog.getByTestId("role-perm-value-Hosting")).toHaveText("Lecture et écriture");
    await expect(dialog).not.toContainText("LEGACY_");
    await closeWithEscape(actor);
    const history = page.getByTestId("app-perms-history-btn");
    await history.press("Enter");
    await expect(dialog.getByTestId("app-perms-matrix-history-empty")).toBeVisible();
    await closeWithEscape(history);
    await expect(hosting).toHaveValue("Read");
    await save.press("Enter");
    await expect(dialog.getByRole("listitem")).toHaveText(["RSSI", "CSN", "Architecte Applicatif (AA)"]);
    await expect(dialog).not.toContainText("LEGACY_");
    await expect(dialog).not.toContainText("MOA");
    await expect(dialog.getByText("Lecture et écriture →", { exact: true })).toHaveCount(2);
    await page.getByTestId("role-matrix-back").press("Enter");
    await expect(dialog).toBeHidden();
    await expect(save).toBeFocused();
    await save.press("Enter");
    await closeWithEscape(save);
    await expect(compliance).toHaveValue("Read");
    await page.getByTestId("role-matrix-cancel").press("Enter");
    await expect(save).toBeDisabled();
    await expect(compliance).toHaveValue("Write");
    await expect(hosting).toHaveValue("Write");
    await page.reload();
    await expect(compliance).toHaveValue("Write");
    await expect(hosting).toHaveValue("Write");
    expect(requests).toEqual([
      "GET /api/v2/role-types/permissions/matrix",
      "GET /api/v2/actorTypes/aa/inherited-permissions",
      "GET /api/v2/actorTypes/perms-matrix/history",
      "GET /api/v2/role-types/permissions/matrix",
    ]);
  });
}
