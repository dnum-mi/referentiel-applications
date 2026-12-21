import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { skipIfOptionalDataMissing } from "../support/optional-data";
import { test as base } from "../fixtures/test";
import { ApplicationPage, HistoryPage, MetadataDetailPage } from "../pom";

// La suppression d'une application efface aussi son historique. Une entrée
// choisie en tête du journal peut disparaître avec la fin d'un test parallèle.
const test = base.extend<{
  modification: { id: string; applicationId: string; label: string };
}>({
  modification: async ({ data }, use) => {
    const app = await data.createTestApplication(`E2E-HIS-${randomUUID()}`);
    try {
      const id = await data.latestApplicationMetadataId(app.id);
      await use({ id, applicationId: app.id, label: app.label });
    } finally {
      expect(await data.removeApplication(app.id)).toBe(true);
    }
  },
});

/**
 * Non-régression — Historique global & détail des modifications
 * (protocole `qa/protocoles/historique.md`). POM strict : `HistoryPage` / `MetadataDetailPage`.
 */
test.describe("Historique des modifications", () => {
  // La fixture `data` connecte `admin` : `/historique` requiert l'authentification.
  test("HIS-01 - la page Modifications se charge", async ({ page, data }) => {
    void data;
    const history = new HistoryPage(page);
    await history.open();
    await history.expectLoaded();
  });

  test("HIS-02 - la liste affiche au moins une modification", async ({
    page,
    data,
  }) => {
    expect(
      await data.anyMetadata(),
      "Aucune modification dans le journal",
    ).toBeTruthy();

    const history = new HistoryPage(page);
    await history.open();
    await history.expectHasRows();
  });

  test("HIS-03 - filtre par dates futures vide la liste puis l'effacement la rétablit", async ({
    page,
    data,
  }) => {
    expect(
      await data.anyMetadata(),
      "Aucune modification dans le journal",
    ).toBeTruthy();

    const history = new HistoryPage(page);
    await history.open();
    await history.expectHasRows();
    await history.filterFuturePeriodExpectEmpty();
    await history.clearFiltersExpectRows();
  });

  test("HIS-04 - « Voir plus » ouvre le détail d'une modification", async ({
    page,
    modification,
  }) => {
    const history = new HistoryPage(page);
    await history.open();
    await history.openModificationByAuthor(
      `/metadatas/${modification.id}`,
      "admin@example.com",
    );
    await new MetadataDetailPage(page).expectDetailLoaded();
  });

  test("HIS-05 - le détail d'une modification (URL directe) affiche ses champs", async ({
    page,
    modification,
  }) => {
    const detail = new MetadataDetailPage(page);
    await detail.open(modification.id);
    await detail.expectDetailLoaded();
  });

  test("HIS-06 - le bouton « Retour à l'historique » revient à la liste", async ({
    page,
    modification,
  }) => {
    const history = new HistoryPage(page);
    await history.open();
    await history.openModificationByAuthor(
      `/metadatas/${modification.id}`,
      "admin@example.com",
    );
    await new MetadataDetailPage(page).goBackToHistory();
  });

  test("HIS-07 - le détail renvoie vers la fiche application liée", async ({
    page,
    modification,
  }) => {
    const detail = new MetadataDetailPage(page);
    await detail.open(modification.id);
    await detail.expectDetailLoaded();
    await detail.openApplicationFromLink();
    await new ApplicationPage(page).expectTitle(modification.label);
  });

  test("HIS-08 - le détail d'un identifiant inexistant affiche une erreur", async ({
    page,
    data,
  }) => {
    void data;
    const detail = new MetadataDetailPage(page);
    await detail.open("00000000-0000-0000-0000-000000000000");
    await detail.expectNotFoundOrError();
  });

  test("HIS-09 - le tri par colonne recharge la liste", async ({
    page,
    data,
  }) => {
    expect(
      await data.anyMetadata(),
      "Aucune modification dans le journal",
    ).toBeTruthy();

    const history = new HistoryPage(page);
    await history.open();
    await history.expectHasRows();
    await history.sortByColumnExpectReloaded("Application");
  });

  test("HIS-10 - « Voir plus » depuis l'onglet Modifications d'une fiche ouvre le détail", async ({
    page,
    modification,
  }) => {
    const fiche = new ApplicationPage(page);
    await fiche.open(modification.applicationId, "tab-modifications");
    await fiche.expectModificationsTabLoaded();
    expect(await fiche.modificationsSeeMoreCount()).toBeGreaterThan(0);
    await fiche.openFirstModificationDetail();
    await new MetadataDetailPage(page).expectDetailLoaded();
  });

  test("HIS-11 - la pagination de l'historique change de page", async ({
    page,
    data,
  }) => {
    expect(
      await data.anyMetadata(),
      "Aucune modification dans le journal",
    ).toBeTruthy();

    const history = new HistoryPage(page);
    await history.open();
    await history.expectHasRows();
    skipIfOptionalDataMissing(
      !(await history.hasSecondPage()),
      "Une seule page d'historique",
    );
    await history.goToSecondPage();
  });

  test("HIS-12 - le bloc de détails de description n'apparaît que pour une description multi-ligne", async ({
    page,
    data,
    modification,
  }) => {
    const detail = new MetadataDetailPage(page);
    // La création donne une description sur une ligne, le changement de nom
    // ajoute le détail des anciennes et nouvelles valeurs.
    await detail.open(modification.id);
    await detail.expectDetailLoaded();
    await detail.expectDescriptionDetailsHidden();

    const updated = await data.modifyApplication(modification.applicationId, {
      label: `${modification.label}-modifiee`,
    });
    expect(updated).toBeTruthy();
    const updateId = await data.latestApplicationMetadataId(
      modification.applicationId,
    );
    expect(updateId).not.toBe(modification.id);
    await detail.open(updateId);
    await detail.expectDetailLoaded();
    await detail.expectDescriptionDetailsVisible();
  });
});
