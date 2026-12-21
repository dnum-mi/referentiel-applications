import { readFile } from "node:fs/promises";
import { expect, test, type Download, type Page } from "@playwright/test";
import { tabKey } from "./utils";

const authority = "https://sso.example.test";
const excelContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
// Le contenu du classeur est vérifié par les tests backend ; ici, on contrôle
// que la réponse binaire HTTP arrive intacte dans le téléchargement navigateur.
const excelBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x80, 0x01]);

async function prepareSession(page: Page, canExport = true, beta = false, permissions: string[] = []) {
  await page.addInitScript(
    ({ authority }) => {
      sessionStorage.setItem(
        `oidc.user:${authority}:refapp-test`,
        JSON.stringify({
          access_token: "technology-export-test-session",
          token_type: "Bearer",
          scope: "openid profile email",
          profile: { sub: "technology-export-test-user" },
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        }),
      );
    },
    { authority },
  );

  const requests = {
    technologies: [] as URL[],
    technologyExports: [] as URL[],
    applications: [] as URL[],
    applicationExports: [] as URL[],
    applicationViewExports: [] as URL[],
  };

  await page.route("**/api/v2/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/config")) {
      await route.fulfill({
        json: {
          oidcConfigUrl: `${authority}/.well-known/openid-configuration`,
          oidcClientId: "refapp-test",
          oidcScope: "openid profile email",
          version: "test",
          betaFeatures: ["catalogue-excel-export", "product-html-export", "product-powerpoint-export"],
        },
      });
    } else if (url.pathname.endsWith("/users/me")) {
      await route.fulfill({
        json: {
          id: "technology-export-test-user",
          email: "technologies@example.test",
          role: "READER",
          type: "human",
          permissions: ["AppRead", "AppList", ...permissions],
          additionalPermissions: ["TechnologyList", ...(canExport ? ["DataExport"] : []), ...(beta ? ["BetaFeatures"] : [])],
          scopeOrganizationId: null,
          scopeOrganization: null,
          followedApplications: [],
          isBlocked: false,
        },
      });
    } else if (url.pathname.endsWith("/health-check")) {
      await route.fulfill({ json: { etat: "OK", maintenance: false, version: "test" } });
    } else if (url.pathname.endsWith("/technologies/end-of-life/export")) {
      requests.technologyExports.push(url);
      await route.fulfill({ contentType: excelContentType, body: excelBytes });
    } else if (url.pathname.endsWith("/technologies/end-of-life")) {
      requests.technologies.push(url);
      await route.fulfill({
        json: {
          total: 40,
          results: [
            {
              id: "technology-app",
              label: "Application PostgreSQL",
              organizationPaths: ["MI/DNUM"],
              worstStatus: "eol-soon",
              technologies: [{ id: "postgresql", technology: "Base de données", product: "PostgreSQL", version: "13", status: "eol-soon" }],
            },
          ],
        },
      });
    } else if (url.pathname.endsWith("/applications/export/excel")) {
      requests.applicationExports.push(url);
      await route.fulfill({ contentType: excelContentType, body: excelBytes });
    } else if (url.pathname.endsWith("/applications/export/excel-view")) {
      requests.applicationViewExports.push(url);
      await route.fulfill({ contentType: excelContentType, body: excelBytes });
    } else if (url.pathname.endsWith("/applications")) {
      requests.applications.push(url);
      await route.fulfill({ json: { results: [], total: 0, averageIq: 0, technicalDebtPoints: [] } });
    } else {
      await route.fulfill({ json: url.pathname.endsWith("/unread-count") ? { count: 0 } : [] });
    }
  });
  return requests;
}

async function expectExcelDownload(download: Download, filename: RegExp) {
  expect(download.suggestedFilename()).toMatch(filename);
  expect(await download.failure()).toBeNull();
  const path = await download.path();
  if (!path) throw new Error("Le navigateur n'a pas enregistré le fichier Excel.");
  expect(await readFile(path)).toEqual(excelBytes);
}

test("l'export Technologies conserve filtres et tri et télécharge toutes les pages", async ({ page }) => {
  const requests = await prepareSession(page);
  await page.goto("/technologies");
  await expect(page.getByTestId("end-of-life-table")).toContainText("PostgreSQL 13");

  await page.getByTestId("end-of-life-filter-status").selectOption("eol-soon");
  await page.getByRole("textbox", { name: "Organisation", exact: true }).fill(" MI/DNUM ");
  await page.getByRole("textbox", { name: "Recherche", exact: true }).fill(" PostgreSQL ");
  await expect
    .poll(() => {
      const params = requests.technologies.at(-1)?.searchParams;
      return [params?.get("status"), params?.get("organization"), params?.get("search")];
    })
    .toEqual(["eol-soon", "MI/DNUM", "PostgreSQL"]);

  await page.getByTestId("end-of-life-table").getByRole("button", { name: "Application", exact: true }).click();
  await expect.poll(() => requests.technologies.at(-1)?.searchParams.get("order")).toBe("desc");
  const secondPage = page.getByRole("button", { name: "Page 2 sur 3", exact: true });
  await secondPage.click();
  await expect.poll(() => requests.technologies.at(-1)?.searchParams.get("page")).toBe("1");
  await expect(secondPage).toHaveAttribute("aria-current", "page");

  const downloadPromise = page.waitForEvent("download");
  await page.getByTestId("end-of-life-export-excel").click();
  await expectExcelDownload(await downloadPromise, /^technologies_export_\d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(requests.technologyExports).toHaveLength(1);
  expect(Object.fromEntries(requests.technologyExports[0].searchParams)).toEqual({
    status: "eol-soon",
    organization: "MI/DNUM",
    search: "PostgreSQL",
    sortBy: "label",
    order: "desc",
  });
});

test("la consultation Technologies sans DataExport ne propose aucun téléchargement", async ({ page }) => {
  const requests = await prepareSession(page, false);
  await page.goto("/technologies");
  await expect(page.getByTestId("end-of-life-table")).toContainText("PostgreSQL 13");
  await expect(page.getByTestId("end-of-life-export-excel")).toHaveCount(0);
  expect(requests.technologyExports).toEqual([]);
});

test("la vue filtrée conserve le filtre de fin de vie et la vue complète exporte sans filtre", async ({ page }) => {
  const requests = await prepareSession(page, true, true);
  await page.goto("/recherche-application?page=2&technologyEolStatus=eol");
  const filter = page.getByTestId("technology-filter-eol-status");
  if (!(await filter.isVisible())) {
    await page.getByTestId("sidebar-accordion-technologies").getByRole("button").click();
  }
  await expect(filter).toHaveValue("eol");

  await filter.selectOption("eoas-passed");
  await expect(page).toHaveURL((url) => url.searchParams.get("technologyEolStatus") === "eoas-passed" && !url.searchParams.has("page"));
  await expect.poll(() => requests.applications.at(-1)?.searchParams.get("technologyEolStatus")).toBe("eoas-passed");

  await page.getByTestId("catalogue-other-actions").click();
  const downloadPromise = page.waitForEvent("download");
  const completeButton = page.getByTestId("application-export-btn");
  await expect(completeButton).toContainText("Exporter la vue complète");
  await expect(completeButton).toHaveAccessibleName(/^Exporter la vue complète/);
  await completeButton.click();
  await expectExcelDownload(await downloadPromise, /^applications_export_\d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(requests.applicationExports).toHaveLength(1);
  expect(Object.fromEntries(requests.applicationExports[0].searchParams)).toEqual({ iq__isNull: "true", pageSize: "0" });

  const viewDownloadPromise = page.waitForEvent("download");
  const filteredButton = page.getByTestId("application-export-view-btn");
  await expect(filteredButton).toContainText("Exporter la vue filtrée");
  await expect(filteredButton).toHaveAccessibleName(/^Exporter la vue filtrée/);
  await filteredButton.click();
  await expectExcelDownload(await viewDownloadPromise, /^applications_vue_export_\d{4}-\d{2}-\d{2}\.xlsx$/);
  expect(requests.applicationViewExports).toHaveLength(1);
  expect(requests.applicationViewExports[0].searchParams.get("technologyEolStatus")).toBe("eoas-passed");
  expect(requests.applicationViewExports[0].searchParams.get("pageSize")).toBe("0");
  expect(requests.applicationViewExports[0].searchParams.has("page")).toBe(false);

  await page.getByTestId("sidebar-reset-filters-button").click();
  await expect(filter).toHaveValue("");
  await expect(page).toHaveURL((url) => !url.searchParams.has("technologyEolStatus"));
  await expect.poll(() => requests.applications.at(-1)?.searchParams.has("technologyEolStatus")).toBe(false);
});

test("à 1 440 px, les actions restent au niveau du titre et le menu se déroule sans déplacer les résultats", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await prepareSession(page, true, true, ["CreateApplication", "CreateGlobalReport", "QualityCampaignManage"]);
  await page.goto("/recherche-application");
  const title = page.getByTestId("application-search-title");
  const toggle = page.getByTestId("catalogue-other-actions");
  const results = page.getByTestId("application-average-iq");
  await expect(toggle).toHaveAccessibleName("Autres actions");
  await expect(toggle).toHaveClass(/fr-btn--tertiary\b/);
  await page.evaluate(() => document.fonts.ready);
  const center = (element: Element) => {
    const { top, height } = element.getBoundingClientRect();
    return top + height / 2;
  };
  const titleCenter = await title.evaluate(center);
  const create = page.getByTestId("create-application-btn");
  const report = page.getByTestId("report-missing-app");
  await expect(create).not.toHaveClass(/fr-btn--secondary/);
  await expect(report).toHaveClass(/fr-btn--secondary/);
  for (const action of [create, report, toggle]) {
    expect(Math.abs((await action.evaluate(center)) - titleCenter)).toBeLessThan(1);
  }
  await expect(page.getByTestId("create-quality-campaign-btn")).toBeHidden();
  const columns = page.getByTestId("customize-columns-button");
  const listTitle = page.getByRole("heading", { name: "Liste des applications", level: 2 });
  await expect(columns).toBeVisible();
  expect(Math.abs((await columns.evaluate(center)) - (await listTitle.evaluate(center)))).toBeLessThan(1);
  const right = (element: Element) => element.getBoundingClientRect().right;
  expect(await columns.evaluate(right)).toBeCloseTo(await page.locator("#application-results").evaluate(right), 1);
  const position = await results.evaluate(center);
  await toggle.click();
  const dropdown = page.getByRole("group", { name: "Autres actions" });
  await expect(dropdown).toBeVisible();
  await expect(dropdown.getByTestId("customize-columns-button")).toHaveCount(0);
  for (const action of await dropdown.getByRole("button").all()) {
    await expect(action).toHaveClass(/fr-btn--tertiary-no-outline/);
  }
  await expect(page.getByTestId("application-export-view-btn")).toBeVisible();
  await expect(page.getByTestId("create-quality-campaign-btn")).toBeVisible();
  await expect(page.getByTestId("grist-sync-btn")).toHaveCount(0);
  expect(await results.evaluate(center)).toBe(position);
  await title.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("sans autre action disponible, la personnalisation reste accessible près du tableau", async ({ page }) => {
  await prepareSession(page, false);
  await page.goto("/recherche-application");
  await expect(page.getByTestId("application-table")).toBeVisible();
  await expect(page.getByTestId("catalogue-other-actions")).toHaveCount(0);
  const results = page.getByRole("region", { name: "Liste des applications" });
  await expect(results.getByRole("button", { name: "Personnaliser les colonnes" })).toBeVisible();
});

test("sur mobile, le menu et la personnalisation des colonnes se ferment indépendamment avec Échap", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepareSession(page, true, true);
  await page.goto("/recherche-application");

  const toggle = page.getByRole("button", { name: "Autres actions", exact: true });
  const columns = page.getByTestId("customize-columns-button");
  await expect(columns).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const top = await columns.evaluate((el) => el.getBoundingClientRect().top);
  await toggle.press("Enter");
  await page.keyboard.press(tabKey(page));
  await expect(page.getByTestId("application-export-view-btn")).toBeFocused();
  expect(await columns.evaluate((el) => el.getBoundingClientRect().top)).toBe(top);
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  await page.keyboard.press(tabKey(page));
  await expect(columns).toBeFocused();
  await columns.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Personnaliser les colonnes" });
  await expect(dialog).toBeVisible();
  await dialog.getByTestId("close-dialog-button").press("Escape");
  await expect(dialog).toBeHidden();
  await expect(columns).toBeFocused();
});
