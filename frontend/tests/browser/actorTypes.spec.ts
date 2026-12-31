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
    if (pathname.endsWith("/users/me"))
      return route.fulfill({ json: { id: "admin", role: "ADMIN", permissions: ["AdminPanelManage", "GlobalAdminManage"] } });
    if (pathname.endsWith("/users")) return route.fulfill({ json: { results: [], total: 0 } });
    if (pathname.endsWith("/role-types/permissions/matrix")) return route.fulfill({ json: matrix() });
    if (pathname.endsWith("/role-types")) return route.fulfill({ json: roles });
    if (pathname.endsWith("/role-types/ssi")) return route.fulfill({ json: matrix()[1] });
    if (pathname.endsWith("/actorTypes/admin/list")) {
      if (failRefresh) {
        failRefresh = false;
        return route.fulfill({ status: 500, json: {} });
      }
      return route.fulfill({ json: types.map((type) => ({ ...type, actorCount: 0 })) });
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
  const navigation = await new AxeBuilder({ page }).include('[data-testid="admin-theme-tiles"]').include('[role="tablist"]').analyze();
  expect(navigation.violations.map((v) => v.id)).toEqual([]);
  await expect(page.getByTestId("panel-actor-types")).toHaveCSS("opacity", "1");
  const result = await new AxeBuilder({ page }).include('[data-testid="panel-actor-types"]').analyze();
  expect(result.violations).toEqual([]);
  await rights.press("Enter");
  await expect(dialog.getByTestId("role-perm-value-Compliance")).toHaveText("Lecture seule");
  await dialog.getByRole("link", { name: /Sécurité/ }).press("Enter");
  const ssi = page.getByTestId("role-matrix-row-ssi");
  await expect(ssi.getByRole("rowheader")).toBeFocused();
  // La séparation des groupes ne doit pas faire perdre les modifications en attente dans la matrice.
  const permission = page.getByTestId("role-matrix-ssi-Compliance").getByRole("combobox");
  await permission.selectOption({ label: "Écriture" });
  await page.getByRole("button", { name: "Utilisateurs", exact: true }).click();
  await expect(page.getByTestId("admin-users-title")).toBeVisible();
  await page.getByRole("button", { name: "Droits", exact: true }).click();
  await page.getByRole("tab", { name: "Matrice des permissions" }).click();
  await expect(permission).toHaveValue("Write");
  await page.getByTestId("role-matrix-cancel").click();
  await page.getByRole("tab", { name: "Types de rôles" }).click();
  await expect(page.getByTestId("admin-role-types-table")).toBeVisible();
  // Le tableau est visible dès le début du fondu DSFR. Mesurer le contraste une fois le panneau opaque.
  await expect(page.getByTestId("panel-role-types")).toHaveCSS("opacity", "1");
  const rolesAudit = await new AxeBuilder({ page }).include('[data-testid="panel-role-types"]').analyze();
  expect(rolesAudit.violations).toEqual([]);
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

test("gère un type au clavier et actualise les rattachements de la matrice sans y dupliquer les actions", async ({ page }) => {
  const role = { id: "ssi", code: "SSI", label: "Sécurité", permissions: { ...allFalsePermissions, ComplianceRead: true } };
  const types = [{ id: "rssi", label: "Responsable", code: "RSSI", roleTypeId: role.id }];
  const writes: string[] = [];
  await page.route("**/api/v2/**", async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (req.method() !== "GET") writes.push(req.method());
    if (pathname.endsWith("/config")) return route.fulfill({ json: { oidcConfigUrl: "https://oidc.example.invalid", oidcClientId: "qa" } });
    if (pathname.endsWith("/users/me")) return route.fulfill({ json: { id: "admin", role: "ADMIN", permissions: ["GlobalAdminManage"] } });
    if (pathname.endsWith("/role-types/permissions/matrix")) return route.fulfill({ json: [{ ...role, actorTypes: types }] });
    if (pathname.endsWith("/role-types")) return route.fulfill({ json: [role] });
    if (pathname.endsWith("/role-types/ssi")) return route.fulfill({ json: role });
    if (pathname.endsWith("/actorTypes") && req.method() === "POST") {
      types.push({ ...req.postDataJSON(), id: "recette" });
      return route.fulfill({ status: 201, json: types[1] });
    }
    if (pathname.endsWith("/actorTypes/admin/list")) return route.fulfill({ json: types.map((type) => ({ ...type, actorCount: 0 })) });
    if (pathname.endsWith("/actorTypes/recette") && req.method() === "PATCH") {
      Object.assign(types[1], req.postDataJSON());
      return route.fulfill({ json: types[1] });
    }
    if (pathname.endsWith("/actorTypes/recette") && req.method() === "DELETE") {
      types.pop();
      return route.fulfill({ status: 204 });
    }
    await route.abort();
  });
  await page.goto("/tests/browser/fixtures/actorTypes.html");
  const dialog = page.getByRole("dialog");
  const matrix = page.getByRole("tab", { name: "Matrice des permissions" });
  const title = page.getByRole("heading", { name: "Types d’acteurs", exact: true });
  const catalog = page.getByRole("tab", { name: "Types d’acteurs" });
  const row = page.getByTestId("role-matrix-row-ssi");
  await page.getByTestId("app-perms-create-actor-type-btn").press("Enter");
  await dialog.getByLabel(/^Code/).fill("QA");
  await dialog.getByLabel(/^Libellé/).fill("Recette");
  await expect(dialog.getByRole("button", { name: "Créer" })).toBeDisabled();
  await dialog.getByRole("combobox").selectOption(role.id);
  await expect(dialog.getByTestId("role-perm-value-Compliance")).toHaveText("Lecture seule");
  await dialog.getByRole("button", { name: "Créer" }).press("Enter");
  await expect(page.getByTestId("actor-type-edit-recette")).toBeVisible();
  await expect(page.getByTestId("app-perms-create-actor-type-btn")).toBeFocused();
  await matrix.press("Enter");
  await expect(row.getByRole("listitem")).toHaveText(["Responsable (RSSI)", "Recette (QA)"]);
  await expect(page.getByRole("tabpanel").getByRole("button", { name: /^(Ajouter|Modifier|Supprimer)/ })).toHaveCount(0);
  await catalog.press("Enter");
  await page.getByRole("button", { name: "Modifier le type d’acteur Recette" }).press("Enter");
  await dialog.getByLabel(/^Libellé/).fill("Contrôle");
  await page.keyboard.press("Tab");
  await expect(dialog.getByLabel("Description")).toBeFocused();
  await dialog.getByRole("button", { name: "Enregistrer" }).press("Enter");
  const remove = page.getByRole("button", { name: "Supprimer le type d’acteur Contrôle" });
  await expect(remove).toBeVisible();
  await expect(title).toBeFocused();
  await matrix.press("Enter");
  await expect(row.getByRole("listitem")).toHaveText(["Responsable (RSSI)", "Contrôle (QA)"]);
  await catalog.press("Enter");
  await remove.press("Enter");
  await dialog.getByRole("button", { name: "Annuler" }).press("Enter");
  await expect(remove).toBeFocused();
  expect(writes).toEqual(["POST", "PATCH"]);
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Confirmer la suppression" }).press("Enter");
  await expect(page.getByTestId("actor-type-rights-rssi")).toBeVisible();
  await expect(remove).toHaveCount(0);
  await expect(title).toBeFocused();
  await matrix.press("Enter");
  await expect(row.getByRole("listitem")).toHaveText(["Responsable (RSSI)"]);
  expect(writes).toEqual(["POST", "PATCH", "DELETE"]);
});

test("réaffecte les acteurs depuis une suppression bloquée, avec aperçu obligatoire au clavier", async ({ page }) => {
  const types = [
    { id: "src", code: "RSSI", label: "Sécurité", actorCount: 3, roleTypeId: "ssi" },
    { id: "dest", code: "CSN", label: "Coordination", actorCount: 1, roleTypeId: "ssi" },
    { id: "default", label: "Défaut", isDefault: true, actorCount: 0 },
  ];
  const writes: string[] = [];
  await page.route("**/api/v2/**", async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname.endsWith("/config")) return route.fulfill({ json: { oidcConfigUrl: "https://oidc.example.invalid", oidcClientId: "qa" } });
    if (pathname.endsWith("/users/me")) return route.fulfill({ json: { id: "admin", role: "ADMIN", permissions: ["GlobalAdminManage"] } });
    if (pathname.endsWith("/role-types")) return route.fulfill({ json: [{ id: "ssi", code: "SSI", label: "Sécurité" }] });
    if (pathname.endsWith("/actorTypes/admin/list")) return route.fulfill({ json: types });
    writes.push(req.method());
    if (pathname.endsWith("/src/actors/preview")) {
      expect(req.postDataJSON()).toEqual({ targetTypeId: "dest", deleteSource: true });
      return route.fulfill({
        json: {
          source: "Sécurité (RSSI)",
          target: "Coordination (CSN)",
          groups: 1,
          individuals: 2,
          withoutApplication: 0,
          applications: [{ id: "alpha", label: "Alpha", assignments: 3 }],
          gains: [],
          losses: [],
          conflicts: [],
          revision: "v1",
        },
      });
    }
    if (pathname.endsWith("/src/actors")) {
      expect(req.postDataJSON()).toEqual({ targetTypeId: "dest", deleteSource: true, revision: "v1" });
      types.shift();
      types[0].actorCount = 4;
      return route.fulfill({ status: 204 });
    }
    await route.abort();
  });
  await page.goto("/tests/browser/fixtures/actorTypes.html");
  const dialog = page.getByRole("dialog");
  const direct = page.getByRole("button", { name: "Réaffecter les acteurs de Sécurité" });
  await direct.press("Enter");
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(direct).toBeFocused();
  await page.getByTestId("actor-type-delete-src").press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("3 affectations en cours");
  const warningAudit = await new AxeBuilder({ page }).include("dialog").analyze();
  expect(warningAudit.violations.map((v) => v.id)).toEqual([]);
  await dialog.getByRole("button", { name: "Réaffecter les acteurs" }).press("Enter");
  await expect(dialog.getByRole("button", { name: "Prévisualiser" })).toBeDisabled();
  await dialog.getByRole("combobox").selectOption("dest");
  await dialog.getByRole("checkbox").press("Space");
  await dialog.getByRole("button", { name: "Prévisualiser" }).press("Enter");
  await expect(dialog.getByRole("region", { name: "Aperçu de la réaffectation" })).toBeFocused();
  await expect(dialog).toContainText("Alpha — 3 affectations");
  await expect(dialog).toContainText("supprimé définitivement");
  expect(writes).toEqual(["POST"]);
  const audit = await new AxeBuilder({ page }).include("dialog").analyze();
  expect(audit.violations.map((v) => v.id)).toEqual([]);
  await dialog.getByRole("button", { name: "Réaffecter et supprimer le type" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Types d’acteurs", exact: true })).toBeFocused();
  await expect(page.getByRole("row").filter({ hasText: "Coordination" }).getByRole("cell", { name: "4", exact: true })).toBeVisible();
  await expect(direct).toHaveCount(0);
  expect(writes).toEqual(["POST", "PATCH"]);
});
