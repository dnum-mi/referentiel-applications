import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { skipIfOptionalDataMissing } from "../support/optional-data";
import { test as base } from "@playwright/test";
import { test, expect } from "../fixtures/test";
import { ApplicationPage, loginAs, SearchPage } from "../pom";
import { captureStepScreenshot } from "../support/screenshots";

/**
 * Non-régression — Catalogue & recherche (protocole `qa/protocoles/catalogue.md`).
 * POM strict : aucune spec ne manipule de sélecteur, tout passe par `SearchPage` / `ApplicationPage`.
 */
test.describe("Catalogue & recherche", () => {
  // CAT-01 n'utilise pas la datafeature (pas de session) → test de base, storage vierge.
  base.describe("CAT-01", () => {
    base.use({ storageState: { cookies: [], origins: [] } });
    base.afterEach(async ({ page }, testInfo) => {
      await captureStepScreenshot(page, testInfo);
    });

    base(
      "CAT-01 - redirige vers la connexion si non authentifié",
      async ({ page }) => {
        await new SearchPage(page).gotoExpectingLogin();
      },
    );
  });

  test("CAT-02 - affiche la liste et l'IQ moyen", async ({ page, data }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.expectListLoaded();
    await search.expectAverageIqVisible();
  });

  test("CAT-03 - recherche par nom met à jour URL et compteur", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.expectListLoaded();
    const initial = await search.totalCount();

    const label = await search.firstRowLabel();
    await search.searchByLabel(label);
    await search.expectSearchApplied(label);

    const filtered = await search.totalCount();
    expect(filtered).toBeGreaterThan(0);
    expect(filtered).toBeLessThanOrEqual(initial);
  });

  test("CAT-07 - réinitialisation des filtres nettoie l'URL", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.expectListLoaded(); // total chargé (> 0) avant de mémoriser l'initial
    const initial = await search.totalCount();

    await search.searchByLabel("will-reset");
    await search.expectSearchApplied("will-reset"); // la recherche est appliquée avant le reset
    await search.resetFilters();
    await expect.poll(() => search.totalCount()).toBe(initial);
  });

  test("CAT-08 - tri par colonne met à jour l'URL", async ({ page, data }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();

    await search.sortByName();
    const firstOrder = search.currentSortOrder();
    await search.sortByName();
    await search.expectSortOrderChangedFrom(firstOrder);

    await search.sortByIq();
  });

  test("CAT-09 - pagination met à jour l'URL", async ({ page, data }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.expectListLoaded();
    skipIfOptionalDataMissing(
      (await search.totalCount()) <= 5,
      "Pas assez de données pour la pagination",
    );

    await search.setPageSize("5");
    await search.goToNextPage();
    await search.goToPrevPage();
  });

  test("CAT-10 - « Mes applications » conserve toutes les fiches de l’administrateur global", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.expectListLoaded();
    const total = await search.totalCount();
    await search.toggleMyAppsAndExpectApplied();
    await search.expectResultsVisible();
    expect(await search.totalCount()).toBe(total);
  });

  test("CAT-10 - un administrateur local retrouve les fiches hors périmètre en désactivant le filtre", async ({
    page,
  }) => {
    await loginAs(page, "scope-admin");
    const search = new SearchPage(page);
    await search.open(new URLSearchParams({ search: "QA-SCOPE-" }));
    await expect.poll(() => search.totalCount()).toBe(2);

    await search.toggleMyAppsAndExpectApplied();
    await expect.poll(() => search.totalCount()).toBe(1);
    expect(await search.firstRowLabel()).toBe("QA-SCOPE-TOTO");

    await search.toggleMyApps();
    await expect.poll(() => search.totalCount()).toBe(2);
    search.expectParamAbsent("myApplications");
    search.expectParamsPresent("search");
  });

  test("CAT-13 - navigation vers la fiche application", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.openFirstApplication();
    await new ApplicationPage(page).expectLoaded();
  });

  test("CAT-04 - filtre par statut reflété dans l'URL", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.filterByStatus("deleted");
    search.expectParamsPresent("currentStatus__in");
  });

  test("CAT-05 - filtre par organisation reflété dans l'URL", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.filterByOrganization("Minist");
    search.expectParamsPresent("organization");
  });

  test("CAT-06 - combinaison de plusieurs filtres dans l'URL", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.filterByStatus("deleted");
    await search.filterByOrganization("Minist");
    await search.searchByLabel("combo");
    await search.expectSearchApplied("combo");
    search.expectParamsPresent("currentStatus__in", "organization", "search");
  });

  test("CAT-11 - colonnes et tri conservés sur petit écran", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.expectTableViewOnDesktop();
    await search.expectTableContentAtCompactWidths();
  });

  test("CAT-12 - persistance des filtres après rechargement", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.filterByStatus("deleted");
    await search.searchByLabel("persist-cat12");
    await search.expectSearchApplied("persist-cat12");

    await search.reload();
    await search.expectSearchApplied("persist-cat12");
    search.expectParamsPresent("currentStatus__in");
  });

  test("CAT-14 - état vide (recherche sans résultat)", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.searchByLabel("zzz-aucune-appli-ne-matche-ce-terme-cat14");
    await search.expectEmptyState();
  });

  test("CAT-15 - export Excel de tout le catalogue autorisé malgré un filtre actif", async ({
    page,
    data,
  }) => {
    const prefix = `E2E-CAT-COMPLETE-${randomUUID()}`;
    const retainedLabel = `${prefix}-retenu`;
    const createdIds: string[] = [];
    try {
      for (const label of [retainedLabel, `${prefix}-écarté`]) {
        createdIds.push((await data.createTestApplication(label)).id);
      }
      const search = new SearchPage(page);
      await search.open();
      await search.searchByLabel(retainedLabel);
      await search.expectSearchApplied(retainedLabel);
      await expect.poll(() => search.totalCount()).toBe(1);

      const download = await search.exportExcel();
      expect(download.suggestedFilename()).toMatch(/\.(xlsx|xls)$/i);
      const path = test.info().outputPath(download.suggestedFilename());
      await download.saveAs(path);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(path);
      const exportedIds = workbook.worksheets[0].getColumn(1).values.slice(2);
      expect(exportedIds).toEqual(expect.arrayContaining(createdIds));
    } finally {
      for (const id of createdIds) await data.removeApplication(id);
    }
  });

  test("CAT-21 - l'export Excel de la vue reprend les colonnes et toutes les lignes filtrées", async ({
    page,
    data,
  }) => {
    const prefix = `E2E-CAT-EXPORT-${randomUUID()}`;
    const filter = `${prefix}-retenu`;
    const labels = [`${filter}-A`, `${filter}-B`];
    const createdIds: string[] = [];

    try {
      for (const label of [...labels, `${prefix}-écarté`]) {
        createdIds.push((await data.createTestApplication(label)).id);
      }

      const search = new SearchPage(page);
      await search.open(new URLSearchParams({ pageSize: "1" }));
      await search.searchByLabel(filter);
      await search.expectSearchApplied(filter);
      await expect.poll(() => search.totalCount()).toBe(2);
      await expect.poll(() => search.rowCount()).toBe(1);

      await search.openColumnCustomization();
      await search.setColumnSelection("Priorité", false);
      await search.enableColumn("Direction métier");
      await search.enableColumn("Statut");
      await search.closeColumnCustomization();

      const download = await search.exportExcelView();
      expect(download.suggestedFilename()).toMatch(
        /^applications_vue_export_\d{4}-\d{2}-\d{2}\.xlsx$/,
      );
      const path = test.info().outputPath(download.suggestedFilename());
      await download.saveAs(path);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(path);

      expect(workbook.worksheets.map(({ name }) => name)).toEqual([
        "Vue du catalogue",
        "Contexte",
      ]);
      const [catalogue, context] = workbook.worksheets;
      expect(
        Array.from(
          { length: catalogue.columnCount },
          (_, index) => catalogue.getCell(1, index + 1).text,
        ),
      ).toEqual([
        "IQ",
        "Nom",
        "Hébergement",
        "Tags",
        "Direction métier",
        "Statut",
      ]);
      expect(catalogue.getColumn(2).values.slice(2)).toEqual(labels);
      expect(catalogue.getColumn(6).values.slice(2)).toEqual([
        "En construction",
        "En construction",
      ]);
      expect(context.getColumn(2).values).toContain(filter);
    } finally {
      for (const id of createdIds) await data.removeApplication(id);
    }
  });

  test("CAT-16 - bascule « Mes abonnements »", async ({ page, data }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.toggleSubscribedAppsAndExpectApplied();
    await search.expectResultsVisible();
  });

  test("CAT-17 - colonnes avancées (MOA/MOE/Plateforme/Fournisseur)", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.openColumnCustomization();

    for (const label of ["MOA", "MOE", "Plateforme", "Fournisseur"]) {
      await search.expectColumnOptionAvailable(label);
      await search.enableColumn(label);
    }
    await search.closeColumnCustomization();

    for (const header of ["MOA", "MOE", "Plateforme", "Fournisseur"]) {
      await search.expectColumnVisible(header);
    }
  });

  test("CAT-18 - tri colonne Hébergement", async ({ page, data }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();
    await search.expectColumnVisible("Hébergement");

    await search.sortByColumn("Hébergement", "hostingDisplay");
    const firstOrder = search.currentSortOrder();
    await search.sortByColumn("Hébergement", "hostingDisplay");
    await search.expectSortOrderChangedFrom(firstOrder);
  });

  test("CAT-19 - tri colonnes avancées (Direction métier, Statut)", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();

    await search.openColumnCustomization();
    await search.enableColumn("Direction métier");
    await search.enableColumn("Statut");
    await search.closeColumnCustomization();

    await search.sortByColumn("Direction métier", "businessDivision");
    await search.sortByColumn("Statut", "status");
  });

  test("CAT-20 - tri colonnes conformité (DIMA, Homologation)", async ({
    page,
    data,
  }) => {
    expect(
      await data.firstApplication(),
      "Aucune application dans le jeu de données",
    ).toBeTruthy();

    const search = new SearchPage(page);
    await search.open();

    await search.openColumnCustomization();
    await search.enableColumn("DIMA");
    await search.enableColumn("Homologation");
    await search.closeColumnCustomization();

    await search.sortByColumn("DIMA", "dima");
    await search.sortByColumn("Homologation", "homologation");
  });
});
