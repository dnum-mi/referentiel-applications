import { expect, test, type Locator, type Page } from "@playwright/test";
import { BASE_URL, login } from "./utils";

function uniqueText(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function openSearchAndOpenGlobalReportModal(page: Page) {
  await login(page);
  await page.goto(`${BASE_URL}/recherche-application`);
  await expect(page.getByTestId("application-search-title")).toBeVisible();
  const reportButton = page.getByTestId("report-missing-app");
  await expect(reportButton).toBeEnabled({ timeout: 20000 });
  await reportButton.click();
  await expect(page.getByTestId("report-modal")).toBeVisible();
}

async function submitGlobalReport(page: Page, description: string) {
  await page.getByTestId("report-description").fill(description);
  // Timeout explicite au-delà des 15s par défaut (actionTimeout) : sous charge CI, WebKit peut
  // mettre plus de temps à déclencher la requête après le clic, sans que ce soit un vrai échec.
  const createReport = page.waitForResponse(
    (response) => response.url().includes("/api/v2/reports") && response.request().method() === "POST",
    { timeout: 30000 },
  );
  await page.getByTestId("report-submit-btn").click();
  return createReport;
}

async function createGlobalReport(page: Page, descriptionPrefix: string) {
  await openSearchAndOpenGlobalReportModal(page);
  const description = uniqueText(descriptionPrefix);

  const createResponse = await submitGlobalReport(page, description);
  expect(createResponse.status()).toBe(201);

  await expect(page.getByTestId("report-modal")).toBeHidden();
  await expect(page.getByTestId("app-toaster")).toContainText("Merci pour votre signalement !");

  return description;
}

async function openFirstApplicationFromSearch(page: Page) {
  await login(page);
  await page.goto(`${BASE_URL}/recherche-application`);
  await expect(page.getByTestId("application-search-title")).toBeVisible();

  const appLink = page.locator('a[href^="/applications/"]:not([href="/applications/creer"])').first();
  await expect(appLink).toBeVisible();
  await appLink.click();

  await expect(page.getByTestId("application-title")).toBeVisible();
}

async function openReportsTabAndSubmitReport(page: Page, description: string) {
  await page.getByRole("tab", { name: "Signalements" }).click();
  const panel = page.getByRole("tabpanel", { name: "Signalements" });
  // Le DSFR déplace le panneau à l’ouverture. Sous WebKit, le bouton peut être visible avant la fin de la transition.
  await expect(panel).toHaveCSS("transform", "none");
  await expect(panel.getByTestId("reports-report-issue")).toBeVisible();
  await panel.getByTestId("report-issue-textarea").fill(description);
  const createReport = page.waitForResponse((response) => response.url().includes("/reports") && response.request().method() === "POST");
  await panel.getByTestId("report-issue-submit-btn").click();
  return createReport;
}

async function openAllReportsTab(page: Page) {
  await login(page);
  await page.goto(`${BASE_URL}/signalements`);
  await expect(page.getByTestId("reports-page-title")).toBeVisible();
  await page.getByRole("tab", { name: "Tous les Signalements" }).click();
  const panel = page.getByTestId("reports-tab-content-tab-all-reports");
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("searchbox", { name: "Rechercher un signalement" })).toBeVisible();
  return panel;
}

function findIssueRowByDescription(scope: Locator, description: string) {
  return scope.locator("tbody tr", { hasText: description }).first();
}

test.describe("Reports flow", () => {
  test.describe.configure({ mode: "serial" });

  test("RI-01 — Afficher le formulaire de déclaration", async ({ page }) => {
    await openSearchAndOpenGlobalReportModal(page);

    await expect(page.getByTestId("report-description")).toBeVisible();
    await expect(page.getByTestId("report-submit-btn")).toBeVisible();
  });

  test("RI-02 — Valider les champs obligatoires", async ({ page }) => {
    await openSearchAndOpenGlobalReportModal(page);

    await page.getByTestId("report-submit-btn").click();

    await expect(page.getByText("Veuillez décrire votre signalement.")).toBeVisible();
    await expect(page.getByTestId("report-modal")).toBeVisible();
  });

  test("RI-03 — Créer la demande et afficher un feedback de succès", async ({ page }) => {
    await createGlobalReport(page, "RI03-global-report");
  });

  test("RI-04 — Se ré-authentifie sans déconnexion quand la session est invalide (401)", async ({ page }) => {
    await openSearchAndOpenGlobalReportModal(page);
    const description = uniqueText("RI04-global-report-401");

    const previousToken = await page.evaluate(() => {
      for (const storage of [localStorage, sessionStorage]) {
        for (const key of Object.keys(storage)) {
          if (!key.startsWith("oidc.user:")) continue;
          const parsed = JSON.parse(storage.getItem(key) ?? "{}") as { access_token?: string };
          if (parsed.access_token) return parsed.access_token;
        }
      }
      return undefined;
    });
    expect(previousToken).toBeTruthy();

    // Invalider uniquement l'envoi testé : un chargement de la page ne doit pas déclencher
    // la reconnexion avant le clic. Le 401 provient bien du backend, sans réponse simulée.
    await page.route(
      "**/api/v2/reports",
      (route) => route.continue({ headers: { ...route.request().headers(), authorization: "Bearer invalid-token" } }),
      { times: 1 },
    );

    const failedCreate = await submitGlobalReport(page, description);
    expect(failedCreate.status()).toBe(401);

    // #2382 : le 401 ne déconnecte plus l'utilisateur. La session SSO Keycloak étant valide, l'app
    // se ré-authentifie de façon transparente (renew silencieux, ou redirection qui rebondit sans
    // ressaisie) et récupère un nouveau token — l'utilisateur ne voit jamais l'écran « Se connecter ».
    await expect
      .poll(
        () =>
          page
            .evaluate((oldToken) => {
              for (const storage of [localStorage, sessionStorage]) {
                for (const key of Object.keys(storage)) {
                  if (!key.startsWith("oidc.user:")) continue;
                  const parsed = JSON.parse(storage.getItem(key) ?? "{}") as {
                    access_token?: string;
                  };
                  if (parsed.access_token && parsed.access_token !== oldToken) return true;
                }
              }
              return false;
            }, previousToken)
            .catch(() => false),
        { timeout: 20000 },
      )
      .toBe(true);

    // Le profil redevient accessible après validation de la nouvelle session par le backend.
    await expect(page.getByRole("banner").getByRole("link", { name: "Mon profil" })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole("banner").getByRole("link", { name: /Se connecter|Sign in/i })).toHaveCount(0);
  });

  test("RI-05 — Signaler depuis une fiche application", async ({ page }) => {
    await openFirstApplicationFromSearch(page);
    const reportDescription = uniqueText("RI05-app-report");

    const createResponse = await openReportsTabAndSubmitReport(page, reportDescription);
    expect(createResponse.status()).toBe(201);

    await expect(page.getByTestId("app-toaster")).toContainText("Votre proposition sera prise en compte prochainement.");
  });

  test("RI-06 — Modifier le statut d'un signalement depuis la liste", async ({ page }) => {
    const globalReportDescription = await createGlobalReport(page, "RI06-global-report");

    const panel = await openAllReportsTab(page);
    const searchInput = panel.getByRole("searchbox", { name: "Rechercher un signalement" });
    await searchInput.fill(globalReportDescription);
    await panel.getByRole("button", { name: "Rechercher" }).click();

    const row = findIssueRowByDescription(panel, globalReportDescription);
    await expect(row).toBeVisible();

    await panel.getByRole("button", { name: "Modifier" }).click();
    const statusSelect = row.locator("select").first();
    await expect(statusSelect).toBeVisible();

    const patchResponse = page.waitForResponse(
      (response) =>
        /\/api\/v2\/reports\/[^/]+/.test(response.url()) && response.request().method() === "PATCH" && response.status() === 200,
    );
    await statusSelect.selectOption("in_progress");
    await patchResponse;

    await panel.getByRole("button", { name: "Arrêter de modifier", exact: true }).click();
    await expect(row).toContainText("En cours");
  });
});
