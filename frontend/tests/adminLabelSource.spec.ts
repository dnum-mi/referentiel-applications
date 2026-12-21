import { test, expect } from "@playwright/test";
import { BASE_URL, login } from "./utils";

test.describe("Admin - Label Sources", () => {
  test.describe.configure({ mode: "serial" });

  const source = `E2E_TEST_SOURCE_${Date.now()}`;
  const updatedSource = `E2E_UPDATED_SOURCE_${Date.now()}`;

  test.beforeEach(async ({ page }) => {
    await login(page);
    await page.goto(`${BASE_URL}/administration`);

    // Onglets regroupés par thème (#2419) : « Gestion des sources » vit sous la tuile « Gestion ».
    await page.getByTestId("admin-theme-tile-management").click();

    const labelSourceTab = page.getByRole("tab", { name: "Gestion des sources" });
    await expect(labelSourceTab).toBeVisible();
    await labelSourceTab.click();

    await expect(page.getByTestId("panel-label-sources")).toBeVisible();
  });

  test("loads admin label sources page", async ({ page }) => {
    await expect(page.getByTestId("admin-label-sources-title")).toBeVisible();
    await expect(page.getByTestId("admin-label-sources-table")).toBeVisible();
  });

  test("creates a label source", async ({ page }) => {
    const now = Date.now();
    await page.clock.install({ time: now });
    await page.clock.pauseAt(now + 1000);

    const createBtn = page.getByTestId("admin-create-label-source-btn");
    await createBtn.click();

    const sourceInput = page.getByTestId("label-source-source");
    await sourceInput.focus();
    // Le focus différé d'ouverture ne doit pas quitter un champ déjà sélectionné.
    await page.clock.runFor(1000);
    await expect(sourceInput).toBeFocused();
    await page.clock.resume();

    await sourceInput.fill(source);
    await expect(sourceInput).toHaveValue(source);

    const [response] = await Promise.all([
      page.waitForResponse((resp) => resp.url().includes("/api/v2/label-sources") && resp.request().method() === "POST"),
      page.getByTestId("admin-save-perms-btn").click(),
    ]);

    expect(response.status()).toBe(201);
  });

  test("edits a label source", async ({ page }) => {
    await page.getByTestId("admin-label-source-search").locator("input").fill(source);
    const row = page.getByRole("row").filter({ has: page.getByText(source, { exact: true }) });
    await row.getByTestId("admin-label-source-edit-btn").click();
    const input = page.getByTestId("label-source-source");
    await expect(input).toHaveValue(source);
    await input.fill(updatedSource);
    // Le filtre peut déplacer la ligne après le clic. La fenêtre doit conserver la saisie.
    await expect(page.getByTestId("admin-label-sources-status")).toHaveText("Résultat 1 à 1 sur 1");
    await expect(input).toHaveValue(updatedSource);

    const [response] = await Promise.all([
      page.waitForResponse((resp) => resp.url().includes("/api/v2/label-sources/") && resp.request().method() === "PATCH"),
      page.getByTestId("admin-save-perms-btn").click(),
    ]);

    expect(response.status()).toBe(200);
  });

  test("deletes a label source", async ({ page }) => {
    await page.getByTestId("admin-label-source-search").locator("input").fill(updatedSource);
    const row = page.getByRole("row").filter({ has: page.getByText(updatedSource, { exact: true }) });
    await row.getByTestId("admin-label-source-delete-btn").click();
    await expect(page.getByTestId("admin-label-sources-status")).toHaveText("Résultat 1 à 1 sur 1");
    await expect(page.getByRole("dialog")).toContainText(updatedSource);

    const [response] = await Promise.all([
      page.waitForResponse((resp) => resp.url().includes("/api/v2/label-sources/") && resp.request().method() === "DELETE"),
      page.getByTestId("admin-delete-confirm-btn").click(),
    ]);

    expect(response.status()).toBe(204);
  });

  test("filters label sources with search", async ({ page }) => {
    const [response] = await Promise.all([
      page.waitForResponse(
        (resp) =>
          resp.request().method() === "GET" &&
          resp.url().includes("/api/v2/label-sources") &&
          new URL(resp.url()).searchParams.get("source") === "E2E",
      ),
      page.getByTestId("admin-label-source-search").locator("input").fill("E2E"),
    ]);

    expect(response.status()).toBe(200);

    await expect(page.getByTestId("admin-label-sources-table")).toBeVisible();
  });
});
