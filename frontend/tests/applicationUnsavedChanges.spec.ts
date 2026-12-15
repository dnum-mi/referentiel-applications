import { expect, test } from "@playwright/test";
import { BASE_URL, gotoSearchPage, login } from "./utils";

test("saisie en création : retour arrière, reprise et abandon", async ({ page }) => {
  await gotoSearchPage(page);
  await page.getByRole("button", { name: "Ajouter une application", exact: true }).click();
  await page.getByTestId("application-label").fill("Saisie conservée");
  await page.evaluate(() => history.back());
  await expect(page.getByTestId("application-cancel-modal")).toBeVisible();
  await page.getByTestId("application-cancel-modal-close").click();
  await expect(page.getByTestId("application-label")).toHaveValue("Saisie conservée");
  await expect(page).toHaveURL(/applications\/creer/);
  await page.getByTestId("application-cancel-btn").click();
  await page.getByTestId("application-cancel-modal-confirm").click();
  await expect(page).toHaveURL(/recherche-application/);
  await expect(page.getByTestId("application-cancel-modal")).toBeHidden();
});

test("saisie en création : confirmation native du rechargement", async ({ page }) => {
  await login(page);
  await page.goto(`${BASE_URL}/applications/creer`);
  await page.getByTestId("application-label").fill("Saisie conservée");
  const dialogPromise = page.waitForEvent("dialog");
  await page.evaluate(() => {
    setTimeout(() => location.reload(), 0);
  });
  const dialog = await dialogPromise;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(page.getByTestId("application-label")).toHaveValue("Saisie conservée");
  await page.getByTestId("application-label").fill("");
  page.on("dialog", () => {
    throw new Error("Un formulaire restauré ne doit pas demander confirmation");
  });
  await page.reload();
  await expect(page.getByTestId("application-label")).toHaveValue("");
});

test("saisie en édition : fermeture, Échap, focus, échec puis succès", async ({ page }) => {
  await gotoSearchPage(page);
  await page.locator('a[href^="/applications/"]:not([href="/applications/creer"])').first().click();
  const editButton = page.getByTestId("info-edit-btn");
  await editButton.focus();
  await editButton.press("Enter");
  const label = page.getByTestId("application-label");
  const original = await label.inputValue();
  await label.fill(`${original} modifiée`);
  const closeButton = page.getByTestId("info-edit-modal").getByRole("button", { name: "Fermer", exact: true });
  await closeButton.focus();
  await closeButton.press("Enter");
  const confirmation = page.getByTestId("application-cancel-modal");
  await expect(confirmation).toBeVisible();
  await confirmation.getByTestId("application-cancel-modal-close").focus();
  await page.keyboard.press("Escape");
  await expect(confirmation).toBeHidden();
  await expect(page.getByTestId("info-edit-modal")).toBeVisible();
  await expect(label).toHaveValue(`${original} modifiée`);
  await expect(closeButton).toBeFocused();

  // Intercepter la mutation évite de modifier les données partagées de recette.
  await page.route("**/applications/*", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    await route.fulfill({ status: 500, json: { statusCode: 500, code: "INTERNAL_ERROR", message: "An internal error occurred." } });
  });
  await page.getByTestId("application-submit-btn").click();
  await expect(page.getByTestId("application-save-error")).toContainText("Une erreur interne est survenue.");
  await page.getByTestId("application-cancel-btn").click();
  await expect(confirmation).toBeVisible();
  await page.getByTestId("application-cancel-modal-close").click();
  const savedLabel = await label.inputValue();
  const applicationUrl = new URL(page.url()).pathname;
  await page.route(`**${applicationUrl}`, async (route) => {
    if (route.request().method() === "GET") {
      const response = await route.fetch();
      return route.fulfill({ response, json: { ...(await response.json()), label: savedLabel } });
    }
    if (route.request().method() !== "PATCH") return route.fallback();
    await route.fulfill({
      status: 200,
      json: { ...route.request().postDataJSON(), id: new URL(route.request().url()).pathname.split("/").pop() },
    });
  });
  await page.getByTestId("application-submit-btn").click();
  await expect(page.getByTestId("info-edit-modal")).toBeHidden();
  await expect(page.getByTestId("info-edit-btn")).toBeFocused();
  await page.getByTestId("info-edit-btn").click();
  await expect(label).toHaveValue(savedLabel);
  await page.getByTestId("application-cancel-btn").click();
  await expect(page.getByTestId("info-edit-modal")).toBeHidden();
});
