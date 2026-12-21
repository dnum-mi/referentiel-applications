import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { BASE_URL, login } from "./utils";

function iqGroupBySelect(page: Page) {
  return page.locator("select[data-testid='iq-chart-groupby-select'], [data-testid='iq-chart-groupby-select'] select").first();
}

function iqStartDateInput(page: Page) {
  return page.locator("input[data-testid='iq-chart-start-date'], [data-testid='iq-chart-start-date'] input").first();
}

function iqEndDateInput(page: Page) {
  return page.locator("input[data-testid='iq-chart-end-date'], [data-testid='iq-chart-end-date'] input").first();
}

async function openQualityPage(page: Page) {
  await login(page);
  await page.goto(`${BASE_URL}/qualite-generale`);
  await expect(page.getByTestId("quality-page")).toBeVisible();
  await expect(page.getByTestId("quality-page-title")).toBeVisible();
}

async function waitQualityDataLoaded(page: Page) {
  await expect(page.getByTestId("global-stats-data")).toBeVisible();
  await expect(page.getByTestId("applications-chart-canvas")).toBeVisible();
  await expect(page.getByTestId("applications-iq-chart-canvas")).toBeVisible();
  await expect(page.getByTestId("iq-chart-canvas")).toBeVisible();
}

async function toggleChartTable(page: Page, tabKey: string, toggleTestId: string, tableTestId: string, canvasTestId: string) {
  const toggle = page.getByTestId(toggleTestId);
  const table = page.getByTestId(tableTestId);
  const canvas = page.getByTestId(canvasTestId);

  await expect(toggle).toBeVisible();
  const chart = toggle.getByRole("radio", { name: "Graphique" });
  const data = toggle.getByRole("radio", { name: "Tableau" });
  await expect(chart).toBeChecked();
  await chart.press("ArrowRight");
  await expect(data).toBeChecked();
  await expect(table).toBeVisible();
  await expect(canvas).toBeHidden();
  await expect(data).toBeFocused();
  await page.keyboard.press(tabKey);
  await expect(table).toBeFocused();
  const accessibleTable = table.getByRole("table");
  await expect(accessibleTable).toHaveAccessibleName(/.+/);
  const plot = canvas.locator("bar-chart, line-chart");
  const [labels] = JSON.parse((await plot.getAttribute("x"))!) as string[][];
  const [values] = JSON.parse((await plot.getAttribute("y"))!) as number[][];
  await expect(accessibleTable.locator("tbody th")).toHaveText(labels);
  await expect(accessibleTable.locator("tbody td")).toHaveText(values.map((value) => value.toLocaleString("fr-FR")));
  await page.keyboard.press(`Shift+${tabKey}`);
  await expect(data).toBeFocused();
  await expect(toggle.getByText("Tableau", { exact: true })).toHaveCSS("outline-style", "solid");
  await data.press("ArrowLeft");
  await expect(chart).toBeChecked();
  await expect(chart).toBeFocused();
  await expect(canvas.locator("canvas")).toBeVisible();
}

async function withDelayedStatsRequests(page: Page, delayMs: number) {
  const delayedPatterns = [
    "/api/v2/applications/count-by-month",
    "/api/v2/applications/count-by-iq",
    "/api/v2/stats/iq-avg/period",
    "/api/v2/actors/count",
    "/api/v2/compliances/count",
    "/api/v2/hostings/count",
    "/api/v2/applications?",
  ];

  await page.route("**/api/v2/**", async (route) => {
    const url = route.request().url();
    if (delayedPatterns.some((pattern) => url.includes(pattern))) {
      await page.waitForTimeout(delayMs);
    }
    await route.continue();
  });
}

test.describe("QualityPage e2e", () => {
  test.beforeEach(async ({ page }) => {
    await openQualityPage(page);
  });

  test("QP-01 — Afficher les KPIs quand des données sont disponibles", async ({ page }) => {
    await waitQualityDataLoaded(page);

    for (let i = 0; i < 4; i++) {
      const item = page.getByTestId(`global-stats-item-${i}`);
      await expect(item).toBeVisible();
      await expect(item).toContainText(/\d+/);
      await expect(item.locator(".fr-card__title")).toHaveCSS("font-weight", "400");
      const value = item.locator(".fr-card__desc");
      await expect(value).toHaveCSS("font-size", "32px");
      await expect(value).toHaveCSS("font-weight", "700");
      await expect(value).toHaveCSS("border-top-width", "0px");
      await expect(value).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }

    const values = page.getByTestId("global-stats-data").locator(".fr-card__desc");
    const tops = await values.evaluateAll((elements) => elements.map((el) => el.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
  });

  test("QP-02 — Afficher un état de chargement pendant la récupération", async ({ page }) => {
    await withDelayedStatsRequests(page, 700);
    await page.reload();

    const possibleLoaders = [
      page.getByTestId("global-stats-loading"),
      page.getByTestId("applications-chart-loading"),
      page.getByTestId("applications-iq-chart-loading"),
      page.getByTestId("iq-chart-loading"),
    ];

    await expect
      .poll(async () => {
        for (const loader of possibleLoaders) {
          if (await loader.isVisible().catch(() => false)) return true;
        }
        return false;
      })
      .toBeTruthy();

    await waitQualityDataLoaded(page);
  });

  test("QP-03 — Mettre à jour les visuels quand la période change", async ({ page }) => {
    await waitQualityDataLoaded(page);
    await expect(iqGroupBySelect(page)).toBeVisible();

    const weekRequest = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v2/stats/iq-avg/period") &&
        response.request().method() === "GET" &&
        response.url().includes("groupBy=week"),
    );

    await iqGroupBySelect(page).selectOption("week");
    await weekRequest;

    await expect(page.getByTestId("iq-chart-error")).toHaveCount(0);
    await expect(page.getByTestId("iq-chart-canvas")).toBeVisible();
  });

  test("QP-04 — Afficher les graphiques et supporter le survol sans crash", async ({ page }) => {
    await waitQualityDataLoaded(page);

    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => {
      pageErrors.push(error);
    });

    const charts = [
      page.getByTestId("applications-chart-canvas"),
      page.getByTestId("applications-iq-chart-canvas"),
      page.getByTestId("iq-chart-canvas"),
    ];

    for (const chart of charts) {
      await expect(chart).toBeVisible();
      await chart.hover();
      await expect(chart).toBeVisible();
    }

    const canvases = page.locator(".statistics-plot canvas");
    const bitmaps = () => canvases.evaluateAll((elements) => elements.map((canvas) => (canvas as HTMLCanvasElement).toDataURL()));
    const before = await bitmaps();
    expect(before).toHaveLength(3);
    await page.evaluate(() => {
      const root = document.documentElement;
      root.dataset.frTheme = root.dataset.frTheme === "dark" ? "light" : "dark";
    });
    await expect.poll(async () => (await bitmaps()).every((bitmap, index) => bitmap !== before[index])).toBe(true);
    expect(pageErrors).toEqual([]);
  });

  for (const viewport of [
    { width: 1440, height: 960 },
    { width: 390, height: 844 },
  ]) {
    test(`QP-05 — Lire les trois graphiques au clavier à ${viewport.width} px`, async ({ page, browserName }, testInfo) => {
      // Sur macOS, Option + Tab inclut les boutons radio dans le parcours clavier de WebKit.
      const tabKey = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
      await page.setViewportSize(viewport);
      await waitQualityDataLoaded(page);
      const pageContent = page.getByTestId("quality-page");
      const sections = pageContent.getByRole("region", {
        name: /Répartition des applications par IQ|Nombre d.applications référencées$|Évolution de l’IQ moyen/,
      });
      const boxes = await sections.evaluateAll((elements) =>
        elements.map((el) => ({ top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom })),
      );
      expect(boxes).toHaveLength(3);
      expect(boxes[1].top).toBeGreaterThanOrEqual(boxes[0].bottom);
      expect(boxes[2].top).toBeGreaterThanOrEqual(boxes[1].bottom);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      for (const id of ["applications-iq-chart", "applications-chart", "iq-chart"]) {
        const toggle = page.getByTestId(`${id}-toggle-view`).getByRole("radio", { name: "Graphique" });
        for (let i = 0; i < 80 && !(await toggle.evaluate((el) => el === document.activeElement)); i++) {
          await page.keyboard.press(tabKey);
        }
        await expect(toggle).toBeFocused();
        await toggleChartTable(page, tabKey, `${id}-toggle-view`, `${id}-table`, `${id}-canvas`);
      }
      await iqGroupBySelect(page).selectOption("week");
      await iqEndDateInput(page).fill(new Date(Date.now() - 86400000).toISOString().slice(0, 10));
      await expect(page.locator("line-chart")).toHaveAttribute("x", /\d{2}\/\d{2}\/\d{4}/);
      await toggleChartTable(page, tabKey, "iq-chart-toggle-view", "iq-chart-table", "iq-chart-canvas");
      const screenshot = testInfo.outputPath("qualite-generale.png");
      await pageContent.screenshot({ path: screenshot });
      await testInfo.attach("Qualité générale", { path: screenshot, contentType: "image/png" });
    });
  }

  test("QP-06 — Afficher un état vide si aucune donnée pour la période", async ({ page }) => {
    await waitQualityDataLoaded(page);
    await expect(iqStartDateInput(page)).toBeVisible();
    await expect(iqEndDateInput(page)).toBeVisible();
    await expect(iqGroupBySelect(page)).toBeVisible();

    await iqStartDateInput(page).fill("2099-01-01");
    await iqEndDateInput(page).fill("2099-01-31");

    const request = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v2/stats/iq-avg/period") &&
        response.request().method() === "GET" &&
        response.url().includes("groupBy=day"),
    );
    await iqGroupBySelect(page).selectOption("day");
    await request;

    await expect(page.getByTestId("iq-chart-no-data")).toContainText("Aucune donnée disponible pour la période sélectionnée.");
    await expect(page.getByTestId("iq-chart-error")).toHaveCount(0);
    await expect(page.getByTestId("iq-chart-toggle-view").getByRole("radio", { name: "Tableau" })).toBeDisabled();
  });

  test("QP-07 — Vérifier l’accessibilité de tous les indicateurs avec Axe", async ({ page }) => {
    await waitQualityDataLoaded(page);

    const quality = page.getByTestId("quality-page");
    for (const name of [
      /^Informations au /,
      /^Répartition des applications par IQ$/,
      /^Nombre d'applications référencées$/,
      /^Évolution de l’IQ moyen /,
    ]) {
      await expect(quality.getByRole("region", { name }).getByRole("heading", { name, level: 2 })).toBeVisible();
    }
    const indicators = quality.getByTestId("global-stats-data");
    await expect(indicators.getByRole("heading", { level: 3 })).toHaveText([
      "Nombre d'applications",
      "Nombre d'acteurs",
      "Nombre de conformités",
      "Nombre d'hébergements",
      "Applications concernées par une fin de vie dans votre périmètre",
    ]);
    const results = await new AxeBuilder({ page }).include("[data-testid='quality-page']").analyze();
    expect(results.violations).toEqual([]);
  });

  test("QP-08 — Les trois tableaux restent lisibles si le navigateur ne peut pas dessiner", async ({ page }) => {
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = () => null;
    });
    await page.reload();
    for (const id of ["applications-iq-chart", "applications-chart", "iq-chart"]) {
      await expect(page.getByTestId(`${id}-render-error`)).toBeVisible();
      const table = page.getByTestId(`${id}-table`).getByRole("table");
      await expect(table).toBeVisible();
      await expect(table.locator("tbody tr").first()).toBeVisible();
    }
  });

  test("QP-09 — Choisir la vue de chaque indicateur indépendamment", async ({ page }) => {
    await waitQualityDataLoaded(page);
    for (const id of ["applications-iq-chart", "applications-chart"]) {
      await page.getByTestId(`${id}-toggle-view`).getByText("Tableau", { exact: true }).click();
    }

    await expect(page.getByTestId("applications-iq-chart-table")).toBeVisible();
    await expect(page.getByTestId("applications-chart-table")).toBeVisible();
    await expect(page.getByTestId("iq-chart-canvas")).toBeVisible();
    await expect(page.getByTestId("iq-chart-toggle-view").getByRole("radio", { name: "Graphique" })).toBeChecked();
  });
});
