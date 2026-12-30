import { test as base } from "@playwright/test";
import { createIsolatedBetaTester } from "../fixtures/beta-tester";
import { test } from "../fixtures/test";
import {
  AccessibilityPage,
  AdminPage,
  ChromePage,
  EndOfLifePage,
  NotFoundPage,
  SiteMapPage,
  switchTo,
} from "../pom";
import { captureStepScreenshot } from "../support/screenshots";

/**
 * Non-régression — Pages transverses (protocole `qa/protocoles/transverse.md`) :
 * plan du site, accessibilité, 404. POM strict. Cas publics en session vierge ; cas connectés via `data`.
 */
test.describe("Pages transverses", () => {
  // --- Cas publics (sans session) ---
  base.describe("public", () => {
    base.use({ storageState: { cookies: [], origins: [] } });
    base.afterEach(async ({ page }, testInfo) => {
      await captureStepScreenshot(page, testInfo);
    });

    base("TRV-01 - le plan du site se charge", async ({ page }) => {
      const sitemap = new SiteMapPage(page);
      await sitemap.open();
      await sitemap.expectLoaded();
    });

    base(
      "TRV-02 - un lien public du plan du site navigue vers sa page",
      async ({ page }) => {
        const sitemap = new SiteMapPage(page);
        await sitemap.open();
        await sitemap.clickPublicLink("Accessibilité", /\/accessibilite/);
      },
    );

    base("TRV-04 - la page Accessibilité se charge", async ({ page }) => {
      const accessibility = new AccessibilityPage(page);
      await accessibility.open();
      await accessibility.expectLoaded();
    });

    base(
      "TRV-05 - une route inconnue affiche la page « non trouvée »",
      async ({ page }) => {
        const notFound = new NotFoundPage(page);
        await notFound.openUnknownRoute();
        await notFound.expectNotFound();
      },
    );

    base(
      "TRV-07 - la page Accessibilité affiche ses sections",
      async ({ page }) => {
        const accessibility = new AccessibilityPage(page);
        await accessibility.open();
        await accessibility.expectSections();
        await accessibility.expectInitialAuditResults();
      },
    );
  });

  // --- Cas connectés ---
  test("TRV-03 - le plan du site connecté liste l'espace connecté", async ({
    page,
    data,
  }) => {
    void data;
    const sitemap = new SiteMapPage(page);
    await sitemap.open();
    await sitemap.expectProtectedSection();
  });

  test("TRV-06 - la page 404 ramène à l’accueil (connecté)", async ({
    page,
    data,
  }) => {
    void data;
    const notFound = new NotFoundPage(page);
    await notFound.openUnknownRoute();
    await notFound.expectNotFound();
    await notFound.clickHomeAndExpectHome();
  });

  test("TRV-08 - la page Technologies liste les applications concernées (#2236)", async ({
    page,
    data,
  }) => {
    void data;
    // Le rôle administrateur porte TechnologyList sans délégation individuelle.
    // `QA-EOL` porte les trois statuts et une technologie saine (seed QA).
    await new ChromePage(page).expectNavItem("Technologies");
    const endOfLife = new EndOfLifePage(page);
    await endOfLife.open();
    await endOfLife.expectLoaded();
    await endOfLife.expectResultsAnnounced();
    await endOfLife.expectApplicationListed("QA-EOL", "Fin de vie");
    // #2801 : toutes les technologies sont visibles dès l'ouverture, y compris saines.
    await endOfLife.expectApplicationHasTechnology("QA-EOL", "Vue.js");

    // Les statuts PARTITIONNENT la liste : filtrer sur « fin de support actif »
    // ne doit pas ramener la technologie déjà en fin de vie, sans quoi les trois
    // filtres se chevaucheraient au lieu de découper la liste.
    await endOfLife.filterByStatus("eoas-passed");
    await endOfLife.expectApplicationListed("QA-EOL", "Fin de support actif");

    await endOfLife.filterByStatus("eol");
    await endOfLife.expectApplicationListed("QA-EOL", "Fin de vie");

    // Seul filtre non partitionnant : « Toutes les technologies » lève la
    // restriction et ramène aussi la ligne saine (Vue.js) de la fixture, sans
    // pastille de gravité.
    await endOfLife.filterByStatus("all");
    await endOfLife.expectApplicationHasTechnology("QA-EOL", "Vue.js");

    // Le trajet qui donne son intérêt à la vue : de la liste vers l'onglet
    // Technologies de la fiche.
    await endOfLife.openApplicationTechnologyTab("QA-EOL");
  });

  test("TRV-10 - Technologies selon la capacité du lecteur et le périmètre de l’administrateur (US-23)", async ({
    page,
    data,
  }) => {
    const reader = await createIsolatedBetaTester(page, data);
    const chrome = new ChromePage(page);
    const siteMap = new SiteMapPage(page);
    const technologies = new EndOfLifePage(page);
    try {
      await reader.setPermissions(["TechnologyList"]);
      await reader.impersonate();
      await siteMap.open();
      await siteMap.expectProtectedLink("Technologies", true);
      await chrome.clickNavItem("Technologies", /\/technologies$/);
      await technologies.searchAndExpectTotal("QA-EOL", 1);
      await technologies.expectApplicationHasTechnology("QA-EOL", "Vue.js");
      await technologies.expectExportAbsent();

      await reader.setPermissions([]);
      await technologies.expectDirectAccessDenied("/technologies");
      await chrome.expectNavItemAbsent("Technologies");
      await siteMap.open();
      await siteMap.expectProtectedLink("Technologies", false);
      await technologies.expectDirectAccessDenied("/fins-de-vie");

      const admin = new AdminPage(page);
      await admin.stopImpersonation();
      await admin.expectNotImpersonating();
      await admin.open();
      await admin.openActionLogsTab();
      await admin.searchActionLogs(reader.email);
      await admin.expectTechnologyAccessLog(reader.email);
    } finally {
      await reader.dispose();
    }

    await switchTo(page, "scope-admin");
    await chrome.clickNavItem("Technologies", /\/technologies$/);
    await technologies.expectLoaded();
    // Visible pour le lecteur global, QA-EOL n’est pas rattachée à TOTO.
    await technologies.searchAndExpectTotal("QA-EOL", 0);
  });
});
