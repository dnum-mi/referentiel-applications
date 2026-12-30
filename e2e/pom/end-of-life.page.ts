import { expect } from "@playwright/test";
import { BasePage } from "./base.page";

/**
 * Page Object — Technologies, suivi des fins de vie (`/technologies`, #2236 ; intitulé #2413).
 *
 * La page affiche par défaut toutes les technologies du périmètre autorisé, y compris saines.
 * Les filtres de fin de vie utilisent les dates déjà persistées ; les assertions distinguent
 * une sélection vide d'un échec de chargement.
 */
export class EndOfLifePage extends BasePage {
  private title = () => this.byTestId("end-of-life-page-title");
  private table = () => this.byTestId("end-of-life-table");
  private empty = () => this.byTestId("end-of-life-empty");
  private status = () => this.byTestId("end-of-life-status");
  private statusFilter = () => this.byTestId("end-of-life-filter-status");
  private clearFilters = () => this.byTestId("end-of-life-clear-filters");

  async open(): Promise<void> {
    await this.goto("/technologies");
    await expect(this.title()).toBeVisible();
    // #2413 : le h1 reprend l'entrée de menu ; sans cette attente, un retour à
    // l'ancien intitulé laisserait TRV-08 vert alors que le protocole QA l'annonce.
    await expect(this.title()).toHaveText("Technologies");
  }

  async expectDirectAccessDenied(path: "/technologies" | "/fins-de-vie") {
    await this.goto(path);
    await this.expectToaster(
      "Accès interdit : vous ne disposez pas des droits nécessaires pour consulter les technologies de ce périmètre.",
    );
    await expect(this.byTestId("home-title")).toBeVisible();
    await expect(this.byTestId("end-of-life-page")).toHaveCount(0);
  }

  async expectExportAbsent() {
    await expect(this.byTestId("end-of-life-export-excel")).toHaveCount(0);
  }

  async searchAndExpectTotal(label: string, total: number) {
    const pending = this.page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        response.request().method() === "GET" &&
        url.pathname.endsWith("/technologies/end-of-life") &&
        url.searchParams.get("search") === label
      );
    });
    await this.byTestId("end-of-life-page")
      .getByRole("textbox", { name: "Recherche", exact: true })
      .fill(label);
    const response = await pending;
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.total).toBe(total);
    if (total === 0) {
      expect(body.results).toEqual([]);
      await expect(this.empty()).toBeVisible();
      await expect(this.status()).toContainText("Aucune application concernée");
      await expect(this.table()).toHaveCount(0);
    }
  }

  /** La page a chargé : soit un tableau, soit l'état vide explicite — jamais ni l'un ni l'autre. */
  async expectLoaded(): Promise<void> {
    await expect(this.table().or(this.empty()).first()).toBeVisible();
  }

  /** Le compteur de résultats est restitué aux technologies d'assistance (RGAA 7.5). */
  async expectResultsAnnounced(): Promise<void> {
    await expect(this.status()).toContainText(
      /Résultat \d+ à \d+ sur \d+|Aucune application concernée/,
    );
  }

  /**
   * Applique un filtre de statut et attend le rechargement.
   * On attend la requête plutôt qu'un délai : la liste est débouncée (300 ms).
   */
  async filterByStatus(
    status: "eol" | "eol-soon" | "eoas-passed" | "all",
  ): Promise<void> {
    const refetch = this.page
      .waitForResponse(
        (response) =>
          /\/technologies\/end-of-life\?/.test(response.url()) &&
          response.request().method() === "GET",
        { timeout: 10_000 },
      )
      .catch(() => null);
    // Le `data-testid` de `DsfrSelect` atterrit sur le `<select>` lui-même.
    await this.statusFilter().selectOption(status);
    await refetch;
  }

  async clearAllFilters(): Promise<void> {
    await this.clearFilters().click();
  }

  /** Vérifie que l'application `label` est listée, avec le statut attendu sur l'une de ses technologies. */
  async expectApplicationListed(
    label: string,
    statusLabel: string | RegExp,
  ): Promise<void> {
    const row = this.table().locator("tbody tr").filter({ hasText: label });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(statusLabel);
  }

  /**
   * Vérifie que l'application `label` est listée avec une technologie dont le texte contient
   * `productText` — sans présumer d'un badge de gravité, pour une technologie saine (filtre
   * `all`) qui n'en affiche aucun.
   */
  async expectApplicationHasTechnology(
    label: string,
    productText: string,
  ): Promise<void> {
    const row = this.table().locator("tbody tr").filter({ hasText: label });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(productText);
  }

  /**
   * Ouvre la fiche de l'application `label` et vérifie qu'on arrive sur son onglet
   * Technologies — le trajet qui donne son intérêt à la vue : de la liste vers l'action.
   */
  async openApplicationTechnologyTab(label: string): Promise<void> {
    await this.table()
      .locator("tbody tr")
      .filter({ hasText: label })
      .locator('[data-testid^="end-of-life-row-"]')
      .first()
      .click();
    await expect(this.page).toHaveURL(
      /\/applications\/[^/]+\/tab-technologies/,
    );
  }
}
