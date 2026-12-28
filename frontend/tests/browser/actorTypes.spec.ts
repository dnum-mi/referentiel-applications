import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { allFalsePermissions } from "../../src/components/admin/role-permissions.fixture";

test("ouvre le rôle depuis les deux fiches, réaffecte uniquement RSSI et réessaie la lecture après un échec", async ({ page }) => {
  const roles = [
    { id: "archi", code: "ARCHI", label: "Architecte", permissions: { ...allFalsePermissions, HostingRead: true } },
    { id: "ssi", code: "SSI", label: "Sécurité", permissions: { ...allFalsePermissions, ComplianceRead: true } },
  ];
  const types = ["RSSI", "CSN", "AQSSI"].map((code) => ({ id: code, code, label: code, roleTypeId: "ssi" }));
  const matrix = () => roles.map((role) => ({ ...role, actorTypes: types.filter((type) => type.roleTypeId === role.id) }));
  let failRefresh = false;
  const writes: string[] = [];
  await page.route("**/api/v2/**", async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (req.method() !== "GET") writes.push(req.method() + " " + pathname);
    if (pathname.endsWith("/config")) return route.fulfill({ json: { oidcConfigUrl: "https://oidc.example.invalid", oidcClientId: "qa" } });
    if (pathname.endsWith("/users/me")) return route.fulfill({ json: { id: "admin", role: "ADMIN", permissions: ["GlobalAdminManage"] } });
    if (pathname.endsWith("/role-types/permissions/matrix")) return route.fulfill({ json: matrix() });
    if (pathname.endsWith("/role-types")) return route.fulfill({ json: roles });
    if (pathname.endsWith("/role-types/ssi")) return route.fulfill({ json: matrix()[1] });
    if (pathname.endsWith("/actorTypes")) {
      if (failRefresh) {
        failRefresh = false;
        return route.fulfill({ status: 500, json: {} });
      }
      return route.fulfill({ json: { results: types, total: types.length } });
    }
    if (pathname.endsWith("/RSSI/inherited-permissions")) {
      const role = roles.find((r) => r.id === types[0].roleTypeId)!;
      return route.fulfill({ json: { role, permissions: role.permissions } });
    }
    if (pathname.endsWith("/RSSI/role/preview")) {
      return route.fulfill({
        json: {
          currentRole: "Sécurité",
          nextRole: "Architecte",
          revision: "v1",
          gains: ["Hébergement"],
          losses: ["Conformité"],
          applications: [],
        },
      });
    }
    if (pathname.endsWith("/RSSI/role")) {
      expect(req.postDataJSON()).toEqual({ roleTypeId: "archi", revision: "v1" });
      types[0].roleTypeId = "archi";
      failRefresh = true;
      return route.fulfill({ json: {} });
    }
    await route.abort();
  });
  await page.goto("/tests/browser/fixtures/actorTypes.html");
  const dialog = page.getByRole("dialog");
  const rights = page.getByTestId("actor-type-rights-RSSI");
  const actors = page.getByRole("tab", { name: "Types d’acteurs" });
  await expect(page.getByTestId("admin-actor-types-table")).toBeVisible();
  const result = await new AxeBuilder({ page }).include('[data-testid="panel-actor-types"]').analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
  await rights.press("Enter");
  await expect(dialog.getByTestId("role-perm-value-Compliance")).toHaveText("Lecture seule");
  await dialog.getByRole("link", { name: /Sécurité/ }).press("Enter");
  const ssi = page.getByTestId("role-matrix-row-ssi");
  await expect(ssi.getByRole("rowheader")).toBeFocused();
  await page.getByRole("tab", { name: "Types de rôles" }).click();
  await expect(page.getByTestId("admin-role-types-table")).toBeVisible();
  const rolesAudit = await new AxeBuilder({ page }).include('[data-testid="panel-role-types"]').analyze();
  expect(rolesAudit.violations.map((v) => v.id)).toEqual([]);
  await page.getByTestId("admin-role-type-detail-btn-SSI").press("Enter");
  await dialog.getByRole("button", { name: "Modifier les permissions" }).press("Enter");
  await expect(ssi.getByRole("rowheader")).toBeFocused();
  await actors.click();
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  await page.getByTestId("actor-type-reassign-RSSI").press("Enter");
  await dialog.getByRole("combobox").selectOption("archi");
  await dialog.getByRole("button", { name: "Prévisualiser" }).press("Enter");
  await expect(dialog).toContainText("Hébergement");
  await expect(dialog).toContainText("Conformité");
  await dialog.getByRole("button", { name: "Confirmer le changement de rôle" }).press("Enter");
  await expect(page.getByTestId("panel-actor-types").getByRole("alert")).toContainText("Impossible d’actualiser");
  await expect(rights).toHaveCount(0);
  await page.getByRole("button", { name: "Réessayer" }).press("Enter");
  await rights.press("Enter");
  await expect(dialog.getByTestId("role-perm-value-Compliance")).toHaveText("Aucun droit");
  await dialog.getByRole("link", { name: /Architecte/ }).press("Enter");
  await expect(page.getByTestId("role-matrix-row-archi").getByRole("rowheader")).toBeFocused();
  await expect(ssi.getByRole("listitem")).toHaveText(["CSN (CSN)", "AQSSI (AQSSI)"]);
  expect(writes).toEqual(["POST /api/v2/actorTypes/RSSI/role/preview", "PATCH /api/v2/actorTypes/RSSI/role"]);
});
