import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { RelationGraphDto } from "../../src/client";

const network: RelationGraphDto = {
  rootId: "root",
  nodes: [
    { id: "root", label: "Application de démonstration", status: "in_production" },
    { id: "a", label: "Alpha" },
    { id: "b", label: "Beta" },
    { id: "c", label: "Gamma" },
  ],
  edges: [
    { id: "1", sourceId: "root", sourceLabel: "Application de démonstration", targetId: "a", targetLabel: "Alpha", type: "is_part_of" },
    {
      id: "2",
      sourceId: "root",
      sourceLabel: "Application de démonstration",
      targetId: "b",
      targetLabel: "Beta",
      type: "is_service_user_of",
    },
    { id: "3", sourceId: "b", sourceLabel: "Beta", targetId: "c", targetLabel: "Gamma", type: "is_correlated_with" },
  ],
};

function viewSelector(page: Page) {
  return page.getByRole("group", { name: "Vue des relations", exact: true });
}

async function openRelations(page: Page, { empty = false, readOnly = false } = {}) {
  await page.route("**/api/v2/config", (route) =>
    route.fulfill({
      json: {
        oidcConfigUrl: "http://localhost/oidc/.well-known/openid-configuration",
        oidcClientId: "browser-test",
        footerLinks: [],
        betaFeatures: [],
      },
    }),
  );
  await page.route("**/api/v2/applications/root/relations", (route) =>
    route.fulfill({
      json: empty
        ? []
        : [
            {
              id: "1",
              applicationSourceId: "root",
              applicationTargetId: "a",
              sourceApplication: { id: "root", label: "Application de démonstration" },
              targetApplication: { id: "a", label: "Alpha" },
              type: "is_part_of",
            },
          ],
    }),
  );
  await page.route("**/api/v2/applications/root/relations/graph?*", (route) => {
    const depth = Number(new URL(route.request().url()).searchParams.get("depth"));
    return route.fulfill({
      json: empty
        ? { ...network, nodes: network.nodes.slice(0, 1), edges: [] }
        : depth === 1
          ? { ...network, nodes: network.nodes.slice(0, 3), edges: network.edges.slice(0, 2) }
          : network,
    });
  });
  await page.goto(`/tests/browser/fixtures/relations.html${readOnly ? "?readOnly" : ""}`);
  await expect(viewSelector(page).getByRole("radio", { name: "Liste" })).toBeChecked();
  await expect(viewSelector(page).getByRole("radio", { name: "Graphe" })).not.toBeChecked();
}

async function showGraph(page: Page) {
  await viewSelector(page).getByText("Graphe", { exact: true }).click();
  await expect(viewSelector(page).getByRole("radio", { name: "Graphe" })).toBeChecked();
  await expect(page.getByRole("group", { name: /Relations de Application de démonstration/ })).toBeVisible();
}

for (const mobile of [false, true]) {
  test(`permet de réessayer une suppression refusée depuis ${mobile ? "la carte" : "le tableau"} (#2383)`, async ({ page }) => {
    if (mobile) await page.setViewportSize({ width: 390, height: 844 });
    await openRelations(page);
    let attempts = 0;
    await page.route("**/api/v2/applications/root/relations/1", (route) => {
      expect(route.request().method()).toBe("DELETE");
      attempts++;
      return attempts === 1 ? route.fulfill({ status: 403, json: {} }) : route.fulfill({ status: 204 });
    });
    if (mobile) {
      await page.getByRole("button", { name: "Supprimer", exact: true }).click();
    } else {
      await page.getByTestId("relation-row-select-1").check();
      await page.getByTestId("relation-delete-selected-btn").click();
    }

    const dialog = page.getByRole("dialog", { name: "Confirmation de suppression" });
    const confirm = dialog.getByRole("button", { name: "Confirmer" });
    await confirm.click();
    await expect(dialog.getByRole("alert")).toContainText("Vous pouvez réessayer");
    if (!mobile) await expect(page.getByTestId("relation-row-select-1")).toBeChecked();
    await page.route("**/api/v2/applications/root/relations", (route) => route.fulfill({ json: [] }));
    await confirm.click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("relations-empty")).toBeVisible();
    expect(attempts).toBe(2);
  });
}

test("modifie le sens du remplacement et sépare l’application du champ de médiation", async ({ page }) => {
  await openRelations(page);
  const edit = page.getByRole("button", { name: "Modifier la relation", exact: true });
  await edit.click();
  const modal = page.getByRole("dialog", { name: "Modifier une relation" });
  const tag = modal.getByText("Alpha", { exact: true });
  const label = modal.getByText("Rechercher un service de médiation (optionnel)", { exact: true });
  await expect(tag).toBeVisible();
  const box = (await tag.boundingBox())!;
  expect((await label.boundingBox())!.y - box.y - box.height).toBeGreaterThanOrEqual(16);

  const type = modal.getByLabel("Type de relation");
  await type.selectOption({ label: "Est remplacée par" });
  const incoming = {
    applicationSourceId: "a",
    applicationTargetId: "root",
    type: "in_replacement_of",
    mediationServiceId: null,
  };
  const relation = { ...incoming, id: "1", sourceApplication: network.nodes[1], targetApplication: network.nodes[0] };
  await page.route("**/api/v2/applications/root/relations/1", (route) => {
    expect(route.request().method()).toBe("PATCH");
    expect(route.request().postDataJSON()).toEqual(incoming);
    return route.fulfill({ json: relation });
  });
  await page.route("**/api/v2/applications/root/relations", (route) => route.fulfill({ json: [relation] }));
  await modal.getByRole("button", { name: "Enregistrer" }).click();
  await expect(modal).toBeHidden();
  await expect(page.getByTestId("relations-table")).toContainText("Remplacée par");
  await edit.click();
  await expect(type).toHaveValue("successor");
});

test("déclare le successeur depuis la fiche remplacée et conserve la saisie en cas de refus", async ({ page }) => {
  await openRelations(page, { empty: true });
  const successor = { id: "b", label: "Beta" };
  const relation = {
    id: "b-root",
    applicationSourceId: successor.id,
    sourceApplication: successor,
    applicationTargetId: "root",
    targetApplication: network.nodes[0],
    type: "in_replacement_of",
    mediationServiceId: null,
    mediationService: null,
  };
  await page.route("**/api/v2/applications?*", (route) =>
    route.fulfill({ json: { results: [successor], technicalDebtPoints: [], total: 1, averageIq: 0 } }),
  );
  await page.route("**/api/v2/applications/root/relations/successor", (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ successorId: successor.id, mediationServiceId: null });
    return route.fulfill({ status: 201, json: relation });
  });
  await page.route("**/api/v2/applications/root/relations/successor", (route) => route.fulfill({ status: 403, json: {} }), { times: 1 });

  await page.getByRole("button", { name: "Ajouter une relation" }).click();
  const modal = page.getByRole("dialog", { name: "Ajouter une relation" });
  await modal.getByLabel("Type de relation").selectOption({ label: "Est remplacée par" });
  await modal.getByRole("combobox", { name: "Rechercher une application", exact: true }).fill("Bet");
  await modal.getByRole("option", { name: "Beta" }).click();
  const preview = modal.getByText("Application de démonstration est remplacée par Beta", { exact: true });
  await expect(preview).toBeVisible();
  await modal.getByRole("button", { name: "Enregistrer" }).click();
  await expect(
    modal
      .getByRole("alert")
      .getByText(
        "Demandez à une personne habilitée à modifier les relations de Application de démonstration de déclarer cette succession.",
        { exact: true },
      ),
  ).toBeVisible();
  await expect(preview).toBeVisible();

  await page.route("**/api/v2/applications/root/relations", (route) => route.fulfill({ json: [relation] }));
  await modal.getByRole("button", { name: "Enregistrer" }).click();
  await expect(modal).toBeHidden();
  const row = page.getByTestId("relations-table").getByRole("row").filter({ hasText: "Remplacée par" });
  await expect(row.getByRole("link", { name: "Beta" })).toHaveAttribute("href", "/applications/b");
});

for (const viewport of [
  { width: 1440, height: 1000 },
  { width: 390, height: 844 },
  { width: 320, height: 800 },
]) {
  const editLabel = viewport.width <= 768 ? "Modifier" : "Modifier la relation";
  for (const empty of [false, true]) {
    const state = empty ? "sans relation" : "avec relations";
    test(`consultation en lecture seule à ${viewport.width}px, réseau ${state}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openRelations(page, { readOnly: true, empty });
      await expect(page.getByRole("button", { name: "Ajouter une relation" })).toBeDisabled();
      if (!empty) await expect(page.getByRole("button", { name: editLabel, exact: true })).toBeDisabled();
      await showGraph(page);
      await expect(page.getByTestId("relations-graph-transcription")).toContainText(empty ? "Aucune relation à afficher" : "Alpha");
    });

    test(`tableau prioritaire à ${viewport.width}px, réseau ${state}`, async ({ page }, testInfo) => {
      await page.setViewportSize(viewport);
      const graphRequests: string[] = [];
      page.on("request", (request) => {
        if (new URL(request.url()).pathname.endsWith("/relations/graph")) graphRequests.push(request.url());
      });
      await openRelations(page, { empty });
      await expect(page.getByRole("button", { name: "Ajouter une relation" })).toBeEnabled();
      if (!empty) await expect(page.getByRole("button", { name: editLabel, exact: true })).toBeEnabled();
      const directRelations = empty ? "relations-empty" : viewport.width <= 768 ? "relation-card" : "relations-table";
      await expect(page.getByTestId(directRelations)).toBeVisible();
      await expect(page.getByTestId("relations-graph-transcription")).toHaveCount(0);
      expect(graphRequests).toHaveLength(0);
      if (directRelations === "relations-table") {
        await expect(page.getByRole("table", { name: "Relations directes de Application de démonstration" })).toBeVisible();
      }
      expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);
      await showGraph(page);
      expect(graphRequests).toHaveLength(1);
      await expect(page.getByTestId(directRelations)).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Gérer les relations directes", exact: true })).toHaveCount(0);
      const labels = viewSelector(page).locator("label");
      await expect(labels).toHaveText(["Liste", "Graphe"]);
      await expect(labels.first()).toBeInViewport();
      await expect(labels.last()).toBeInViewport();
      const listLabel = (await labels.first().boundingBox())!;
      const graphLabel = (await labels.last().boundingBox())!;
      expect(listLabel.y).toBe(graphLabel.y);
      expect(listLabel.x + listLabel.width).toBeCloseTo(graphLabel.x);
      expect(graphLabel.height).toBe((await viewSelector(page).boundingBox())!.height);
      const graph = page.getByRole("region", { name: "Graphe des relations, zone défilante" });
      await expect(graph.locator('a[data-node-id="root"]')).toHaveAccessibleName(
        "Application de démonstration — En production — application racine",
      );
      const graphBox = (await graph.boundingBox())!;
      const filters = (await page.locator(".relation-graph-wrapper .sidebar").boundingBox())!;
      const transcription = (await page.getByTestId("relations-graph-transcription").boundingBox())!;
      const title = (await page.getByRole("heading", { name: "Réseau de relations", exact: true }).boundingBox())!;
      const toolbar = (await page.locator(".network-toolbar").boundingBox())!;
      expect(graphBox.y - title.y - title.height - toolbar.height).toBeLessThan(64);
      expect(graphBox.y).toBeLessThan(viewport.height);
      if (viewport.width <= 992) {
        expect(filters.y).toBeGreaterThan(graphBox.y + graphBox.height);
        expect(transcription.y).toBeGreaterThan(filters.y + filters.height);
      } else {
        expect(filters.x + filters.width).toBeLessThan(graphBox.x);
        expect(transcription.x).toBe(graphBox.x);
        expect(transcription.y).toBeGreaterThan(graphBox.y + graphBox.height);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const root = (await page.locator('svg a[data-node-id="root"]').boundingBox())!;
      expect(root.x).toBeGreaterThanOrEqual(graphBox.x);
      expect(root.x + root.width).toBeLessThanOrEqual(graphBox.x + graphBox.width);
      await expect(page.locator("details.navigation-help")).not.toHaveAttribute("open", "");
      await expect(graph).toHaveAccessibleDescription(/Réseau des applications liées/);
      if (!empty) await page.screenshot({ path: testInfo.outputPath("relations.png"), fullPage: true });
      await page.getByRole("link", { name: "Consulter la liste complète du graphe" }).click();
      await expect(page.getByTestId("relations-graph-transcription")).toBeFocused();
      await expect(page.getByTestId("relations-graph-transcription")).toContainText(empty ? "Aucune relation à afficher" : "Alpha");
      const axe = await new AxeBuilder({ page }).include("main").analyze();
      expect(axe.violations).toEqual([]);
    });
  }
}

test("permet de choisir la vue et de parcourir les liens du graphe au clavier", async ({ page }) => {
  await openRelations(page);
  const selector = viewSelector(page);
  const list = selector.getByRole("radio", { name: "Liste" });
  const network = selector.getByRole("radio", { name: "Graphe" });
  await list.press("ArrowRight");
  await expect(network).toBeFocused();
  await expect(network).toBeChecked();
  await expect(list).not.toBeChecked();
  await expect(selector.getByText("Graphe", { exact: true })).toHaveCSS("outline-style", "solid");

  const graph = page.getByRole("group", { name: /Relations de Application de démonstration/ });
  await page.getByRole("region", { name: "Graphe des relations, zone défilante" }).focus();
  await page.keyboard.press("Tab");
  const root = graph.getByRole("link", { name: /Application de démonstration.*racine/ });
  await expect(root).toBeFocused();
  await page.keyboard.press("Tab");
  const alpha = graph.getByRole("link", { name: "Alpha", exact: true });
  await expect(alpha).toBeFocused();
  await root.hover();
  await selector.getByText("Graphe", { exact: true }).hover();
  await expect(alpha.locator("rect")).toHaveAttribute("stroke-width", "4");
  await expect(alpha).toHaveAttribute("href", "/applications/a");

  await network.press("ArrowLeft");
  await expect(list).toBeFocused();
  await expect(list).toBeChecked();
  await expect(network).not.toBeChecked();
  await expect(selector.getByText("Liste", { exact: true })).toHaveCSS("outline-style", "solid");
  await expect(page.getByTestId("relations-table")).toBeVisible();
});

test("conserve profondeur et filtres lors de l’aller-retour Graphe / Liste", async ({ page }) => {
  await openRelations(page);
  await showGraph(page);
  await page.getByRole("spinbutton").fill("2");
  await page.getByRole("spinbutton").press("Tab");
  await expect(page.getByTestId("relations-graph-status")).toContainText("4 applications et 3 relations");
  const filter = page.getByRole("checkbox", { name: /fait partie de/ });
  await filter.focus();
  await filter.press("Space");
  await expect(page.getByTestId("relations-graph-status")).toContainText("3 applications et 2 relations");
  await viewSelector(page).getByRole("radio", { name: "Graphe" }).press("ArrowLeft");
  await expect(page.getByTestId("relations-table")).toBeVisible();
  await expect(page.getByTestId("relations-graph-transcription")).toHaveCount(0);
  await viewSelector(page).getByRole("radio", { name: "Liste" }).press("ArrowRight");
  await expect(page.getByRole("spinbutton")).toHaveValue("2");
  await expect(filter).not.toBeChecked();
  await expect(page.getByTestId("relations-graph-transcription").locator("tbody tr")).toHaveCount(2);
  await expect(page.locator("svg a[data-node-id]")).toHaveCount(3);
});

test("ouvre l’aide au clavier et permet de déplacer la vue et les nœuds", async ({ page }) => {
  await openRelations(page);
  await showGraph(page);
  const summary = page.locator("summary", { hasText: "Aide à la navigation" });
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("details.navigation-help")).toHaveAttribute("open", "");
  const graph = page.getByRole("group", { name: /Relations de Application/ });
  const viewport = graph.locator(":scope > g");
  await page.getByRole("button", { name: "Zoomer", exact: true }).click();
  await expect(viewport).toHaveAttribute("transform", /scale\(1.25\)/);
  const oldTransform = await viewport.getAttribute("transform");
  const pan = page.getByRole("button", { name: "Déplacer la vue à gauche" });
  await pan.focus();
  await pan.press("Enter");
  await expect(viewport).not.toHaveAttribute("transform", oldTransform!);
  await expect(pan).toBeFocused();
  const node = page.locator('svg a[data-node-id="root"]');
  const oldPosition = await node.getAttribute("transform");
  await page.getByRole("button", { name: "Déplacer le nœud à droite" }).click();
  await expect(node).not.toHaveAttribute("transform", oldPosition!);
});

test("garde la racine visible dans un graphe de hauteur réduite en paysage", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await openRelations(page, { empty: true });
  await showGraph(page);
  const graph = (await page.getByRole("region", { name: "Graphe des relations, zone défilante" }).boundingBox())!;
  const root = (await page.locator('svg a[data-node-id="root"]').boundingBox())!;
  expect(root.y).toBeGreaterThanOrEqual(graph.y);
  expect(root.y + root.height).toBeLessThanOrEqual(graph.y + graph.height);
});

test("affiche la suppression groupée uniquement tant qu’une relation est sélectionnée", async ({ page }) => {
  await openRelations(page);
  const checkbox = page.getByTestId("relation-row-select-1");
  const remove = page.getByTestId("relation-delete-selected-btn");
  await expect(checkbox).not.toBeChecked();
  await expect(remove).toHaveCount(0);
  const rowTop = () => checkbox.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const initialTop = await rowTop();
  await checkbox.check();
  await expect(remove).toBeVisible();
  await expect(remove).toBeEnabled();
  expect(await rowTop()).toBe(initialTop);
  await checkbox.uncheck();
  await expect(remove).toHaveCount(0);
  expect(await rowTop()).toBe(initialTop);
});

test("donne un accès direct à la gestion et respecte les permissions", async ({ page }) => {
  await openRelations(page);
  await expect(page.getByRole("button", { name: "Ajouter une relation" })).toBeEnabled();
  await expect(page.getByTestId("relations-table")).toBeVisible();
  await expect(page.getByTestId("relation-edit-btn")).toBeEnabled();
  await page.getByTestId("relation-edit-btn").click();
  await expect(page.getByTestId("relation-edit-modal")).toBeVisible();

  await openRelations(page, { readOnly: true });
  await expect(page.getByRole("button", { name: "Ajouter une relation" })).toBeDisabled();
  await expect(page.getByTestId("relation-edit-btn")).toBeDisabled();
  await page.getByTestId("relation-row-select-1").check();
  await expect(page.getByTestId("relation-delete-selected-btn")).toHaveCount(0);
});
