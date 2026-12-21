import { correlationQaFixture } from "../support/correlation-fixtures";
import { skipIfOptionalDataMissing } from "../support/optional-data";
import { test, expect } from "../fixtures/test";
import { ApplicationPage, SearchPage, loginAs } from "../pom";
import { readFile } from "node:fs/promises";
import { createIsolatedBetaTester } from "../fixtures/beta-tester";

const USER_EMAIL = "user@example.com";

/**
 * Non-régression — Fiche application (protocole `qa/protocoles/fiche-application.md`).
 * La datafeature résout une application réelle avant chaque test ; POM strict.
 */
test.describe("Fiche application", () => {
  test("FIC-25 - exporter une fiche produit PowerPoint sans droits admin", async ({
    page,
    data,
  }) => {
    const application = await data.firstApplication();
    expect(
      application,
      "Aucune application dans le jeu de données",
    ).toBeTruthy();
    const tester = await createIsolatedBetaTester(page, data);
    try {
      await tester.setPermissions(["BetaFeatures"]);
      await tester.impersonate();
      const fiche = new ApplicationPage(page);
      await fiche.open(application!.id);
      await fiche.expectHeader();
      const download = await fiche.exportProduct("powerpoint");
      expect(download.suggestedFilename()).toBe(
        `fiche-produit-${application!.id}.pptx`,
      );
      expect(await download.failure()).toBeNull();
      const path = test.info().outputPath("fiche-produit.pptx");
      await download.saveAs(path);
      const content = await readFile(path);
      expect(content.length).toBeGreaterThan(1000);
      expect(content.subarray(0, 4).toString("hex")).toBe("504b0304");
      await test.info().attach("fiche-produit.pptx", {
        path,
        contentType:
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      });
      await fiche.expectProductExportEnabled("powerpoint");
    } finally {
      await tester.dispose();
    }
  });

  test("FIC-01 - ouverture de la fiche (titre + tags)", async ({
    page,
    data,
  }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id);
    await fiche.expectHeader();
  });

  test("FIC-03 - onglet Acteurs", async ({ page, data }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-actors");
    await fiche.expectActorsTabLoaded();
  });

  test("FIC-04 - onglet Statuts / cycle de vie", async ({ page, data }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-statuses");
    await fiche.expectStatusesTabLoaded();
  });

  test("FIC-05 - onglet Conformités (6 axes)", async ({ page, data }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-compliances");
    await fiche.expectCompliancesTabLoaded();
  });

  test("FIC-07 - onglet Relations + navigation vers la cible", async ({
    page,
  }, testInfo) => {
    await loginAs(page, "admin");
    const { source, target } = correlationQaFixture(
      testInfo.project.name,
      "accepted",
    );
    const fiche = new ApplicationPage(page);
    await fiche.open(source.id, "tab-relations");
    await fiche.expectCorrelationWith(target.id, target.label);
    await fiche.openRelationTarget(target.id);
    await fiche.expectTitle(target.label);
  });

  test("FIC-08 - onglet Liens externes", async ({ page, data }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-links");
    await fiche.expectLinksTabLoaded();
  });

  test("FIC-10 - onglet Qualité (IQ détaillé)", async ({ page, data }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-quality");
    await fiche.expectQualityIndexVisible();
  });

  test("FIC-11 - navigation par onglet via l'URL", async ({ page, data }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-statuses");
    await fiche.openTab("tab-quality");
    await fiche.expectTabActive("tab-quality");
  });

  test("FIC-02 - onglet Informations générales", async ({ page, data }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-infos");
    await fiche.expectInfosTabLoaded();
  });

  test("FIC-06 - axe RGAA (section dédiée)", async ({ page, data }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-compliances");
    await fiche.expectRgaaSectionVisible();
  });

  test("FIC-09 - onglet Sources de données", async ({ page, data }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-data");
    await fiche.expectDataSourcesTabLoaded();
  });

  test("FIC-12 - copier le lien de la fiche", async ({ page, data }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id);
    await fiche.copyLinkAndExpectToast();
  });

  test("FIC-13 - onglet Signalements de l'application", async ({
    page,
    data,
  }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-reports");
    await fiche.expectReportsTabLoaded();
  });

  test("FIC-14 - onglet Modifications (historique)", async ({ page, data }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-modifications");
    await fiche.expectModificationsTabLoaded();
  });

  test("FIC-15 - onglet Informations générales : libellé « Maîtrise des coûts » (dette technique)", async ({
    page,
    data,
  }) => {
    const app = await data.applicationWithTechnicalDebt();
    expect(
      app,
      "Impossible de garantir une application avec dette technique",
    ).toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-infos");
    await fiche.expectCostContainmentLabel();
  });

  test("FIC-16 - onglet Informations générales : un score non noté affiche « Non notée »", async ({
    page,
    data,
  }) => {
    const app = await data.seedTechnicalDebtWithoutCost();
    expect(
      app,
      "Impossible de garantir une application avec dette technique partielle",
    ).toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-infos");
    await fiche.expectCostContainmentNotRated();
  });

  test("FIC-21 - clic sur un tag de la fiche → navigation filtrée sur le tag", async ({
    page,
    data,
  }) => {
    const result = await data.applicationWithTags();
    expect(
      result,
      "Impossible de garantir une application avec au moins un tag",
    ).toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(result!.app.id, "tab-infos");
    await fiche.clickInfoTag(result!.tagValue);

    const search = new SearchPage(page);
    await search.expectTagParamEquals(result!.tagValue);
  });

  test("FIC-17 - tri onglet Acteurs", async ({ page, data }) => {
    const app = await data.applicationWithActors();
    skipIfOptionalDataMissing(
      !app,
      "Aucune application avec acteurs dans le jeu de données",
    );

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-actors");
    await fiche.expectActorsTabLoaded();

    await fiche.sortActorColumn("Organisation");
    await fiche.sortActorColumn("Nom");
  });

  test("FIC-18 - tri onglet Relations", async ({ page }, testInfo) => {
    await loginAs(page, "admin");
    const { source, target } = correlationQaFixture(
      testInfo.project.name,
      "accepted",
    );
    const fiche = new ApplicationPage(page);
    await fiche.open(source.id, "tab-relations");
    await fiche.expectCorrelationWith(target.id, target.label);

    await fiche.sortTabColumn("relations-table", "Application Cible");
    await fiche.sortTabColumn("relations-table", "Relation");
  });

  test("FIC-19 - tri onglet Signalements", async ({ page, data }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-reports");
    await fiche.expectReportsTabLoaded();

    await fiche.sortTabColumn("reports-table", "Date");
    await fiche.sortTabColumn("reports-table", "Auteur");
  });

  test("FIC-20 - tri onglet Modifications (lazy server-side)", async ({
    page,
    data,
  }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id, "tab-modifications");
    await fiche.expectModificationsTabLoaded();

    await fiche.sortModificationsColumn("Date");
    await fiche.sortModificationsColumn("Titre");
  });
  // FIC-22 (#2088) — l'onglet Technologies (ex-« Stack technique » #2083, ex-« Technologie » #2413) suit les droits, comme les autres onglets
  // (défait la « lecture pour tous » de #2027) : un Visiteur (aucun droit Technologie) ne
  // doit pas le voir ; un Lecteur le retrouve via la projection de rôle par application.
  // CONTEXTE navigateur séparé pour la session `user` ; rôle restauré en `finally`.
  test("FIC-22 - l'onglet Technologies est masqué pour un Visiteur", async ({
    browser,
    data,
  }) => {
    // Application jetable : `user` n'y est PAS acteur — ses droits ne peuvent venir ni de
    // la matrice ni du rôle projeté, seul le socle global s'applique (cas isolé du bug).
    const app = await data.createTestApplication(`E2E-FIC22-${Date.now()}`);

    await data.setUserRole(USER_EMAIL, "VISITOR");
    const ctx = await browser.newContext();
    try {
      const userPage = await ctx.newPage();
      await loginAs(userPage, "user");
      const fiche = new ApplicationPage(userPage);

      // Visiteur : la fiche se rend (témoin AppRead du socle) mais SANS l'onglet
      // Technologies — le bouton d'onglet n'est pas rendu du tout. Les workers parallèles
      // (PRM-04/05) peuvent restaurer le rôle Lecteur au même moment → re-poser le rôle
      // avant chaque tentative (pattern PRM-10).
      await expect(async () => {
        await data.setUserRole(USER_EMAIL, "VISITOR");
        await fiche.open(app.id);
        await fiche.expectTabButtonVisible("Informations générales");
        await fiche.expectTabButtonAbsent("Technologies");
      }).toPass({ timeout: 45000 });

      // Lecteur : l'onglet revient via la projection de rôle (READ_APP_PERMISSIONS).
      await expect(async () => {
        await data.resetUser(USER_EMAIL);
        await fiche.open(app.id);
        await fiche.expectTabButtonVisible("Technologies");
      }).toPass({ timeout: 45000 });
    } finally {
      await ctx.close();
      await data.removeApplication(app.id);
      await data.resetUser(USER_EMAIL);
    }
  });

  // FIC-23 (#2454) — fin de vie saisie à la main quand endoflife.date ne peut pas répondre : le
  // champ n'apparaît que pour un produit hors catalogue (ou catalogue indisponible), et la ligne
  // créée garde son badge en signalant « saisie manuelle », sans état d'erreur. Application
  // jetable + suppression de la ligne en `finally` : rien ne doit rester, même en cas d'échec.
  test("FIC-23 - onglet Technologies : fin de vie saisie à la main pour un produit inconnu d'endoflife.date", async ({
    page,
    data,
  }) => {
    // `admin` (datafeature) porte TechnologyWrite sur toute fiche.
    const app = await data.createTestApplication(`E2E-FIC23-${Date.now()}`);
    // Horodaté : aucun risque de rencontrer un produit du catalogue endoflife.date.
    const product = `Outil-E2E-${Date.now()}`;
    // J+30 → « Fin de vie proche », quel que soit le jour d'exécution.
    const eolDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const fiche = new ApplicationPage(page);
    let created = false;
    try {
      await fiche.open(app.id, "tab-technologies");
      await fiche.expectTechnologiesTabLoaded();
      await fiche.addTechnologyWithManualEol(
        "Logiciel interne",
        product,
        "2",
        eolDate,
      );
      created = true;
      await fiche.expectTechnologyManualEol(product, "Fin de vie proche");
    } finally {
      try {
        // Suppression par l'IHM dès que la ligne existe, même si une assertion a échoué.
        if (created) await fiche.deleteTechnology(product);
      } finally {
        // L'application jetable emporte en cascade ce qui aurait pu rester.
        await data.removeApplication(app.id);
      }
    }
  });

  test("FIC-26 - Refus d’un doublon de technologie", async ({
    page,
    data,
  }, testInfo) => {
    const app = await data.createTestApplication(
      `E2E-FIC26-${testInfo.workerIndex}-${Date.now()}`,
    );
    try {
      for (const product of ["Produit initial", "Produit existant"]) {
        expect(
          await data.createTechnology(app.id, "Logiciel", product),
        ).toBeTruthy();
      }
      const fiche = new ApplicationPage(page);
      await fiche.open(app.id, "tab-technologies");
      await fiche.editTechnologyProduct("Produit initial", "Produit existant");
      const response = await fiche.submitTechnology("PATCH");
      expect(response).toMatchObject({
        status: 409,
        body: {
          code: "TECHNOLOGY_PRODUCT_DUPLICATE",
          message:
            "This product already exists for this technology and application.",
        },
      });
      await fiche.expectTechnologySaveError(
        "Ce produit est déjà renseigné pour cette technologie et cette application",
      );
    } finally {
      expect(await data.removeApplication(app.id)).toBe(true);
    }
  });

  test("FIC-27 - Deux champs de technologie trop longs", async ({
    page,
    data,
  }, testInfo) => {
    const app = await data.createTestApplication(
      `E2E-FIC27-${testInfo.workerIndex}-${Date.now()}`,
    );
    try {
      const fiche = new ApplicationPage(page);
      await fiche.open(app.id, "tab-technologies");
      await fiche.enterNewTechnology("Logiciel", "Premier produit", "1");
      expect((await fiche.submitTechnology("POST")).status).toBe(201);
      await fiche.expectTechnologySaved();
      await fiche.enterNewTechnology(
        "A".repeat(101),
        "Produit valide",
        "1".repeat(51),
      );
      const response = await fiche.submitTechnology("POST");
      expect(response).toMatchObject({
        status: 400,
        body: {
          code: "VALIDATION_FAILED",
          message: expect.arrayContaining([
            expect.stringMatching(/techno.*100 characters/i),
            expect.stringMatching(/version.*50 characters/i),
          ]),
          details: expect.arrayContaining([
            { path: "technology", code: "maxLength", params: { max: 100 } },
            { path: "version", code: "maxLength", params: { max: 50 } },
          ]),
        },
      });
      await fiche.expectTechnologySaveError(/technologie[^.]*100 caractères/i);
      await fiche.expectTechnologySaveError(/version[^.]*50 caractères/i);
      await fiche.expectTechnologyDraft(
        "A".repeat(101),
        "Produit valide",
        "1".repeat(51),
      );
      await fiche.correctTechnology("Logiciel", "2");
      expect((await fiche.submitTechnology("POST")).status).toBe(201);
      await fiche.expectTechnologySaved();
    } finally {
      expect(await data.removeApplication(app.id)).toBe(true);
    }
  });
});
