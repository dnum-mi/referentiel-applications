import { expect, type Locator } from "@playwright/test";
import { BasePage } from "./base.page";
import { parseFirstNumber, waitForSearchParams } from "../support/helpers";

const SEARCH_PATH = "/recherche-application";
const STATUS_LABELS: Record<string, string> = {
  under_construction: "En construction",
  to_validate: "À valider",
  poc: "POC (Preuve de concept)",
  in_production_mvp: "MVP en production",
  in_production: "En production",
  in_production_decommissioning: "À décommissionner",
  decommissioned: "Décommissionnée",
  deleted: "Supprimée",
};

/** Page Object — Catalogue & recherche (`/recherche-application`). */
export class SearchPage extends BasePage {
  // --- Locators encapsulés ---
  private title = () => this.byTestId("application-search-title");
  private table = () => this.byTestId("application-table");
  private averageIqTag = () => this.byTestId("application-average-iq");
  private sidebar = () => this.byTestId("sidebar-filter");
  private totalCounter = () => this.byTestId("sidebar-total-count");
  private resetButton = () => this.byTestId("sidebar-reset-filters-button");
  private myAppsToggle = () => this.byTestId("my-apps-filter-toggle");
  private subscribedToggle = () =>
    this.byTestId("my-apps-filter-toggle-subscribed");
  private customizeColumnsButton = () =>
    this.byTestId("customize-columns-button");
  private columnsDialog = () => this.byTestId("customize-columns-dialog");
  private searchInput = () =>
    this.sidebar().getByTestId("application-filter-label");

  // --- Navigation ---
  async open(query?: URLSearchParams): Promise<void> {
    await this.goto(`${SEARCH_PATH}${query?.size ? `?${query}` : ""}`);
    await expect(this.title()).toBeVisible();
    await expect(this.table()).toBeVisible();
  }

  /** Recharge la page et attend la liste (pour vérifier la persistance des filtres). */
  async reload(): Promise<void> {
    await this.page.reload();
    await expect(this.title()).toBeVisible();
  }

  /** Accès non authentifié : doit rediriger vers la page de connexion Keycloak. */
  async gotoExpectingLogin(): Promise<void> {
    await this.goto(SEARCH_PATH);
    await this.page.waitForURL(/\/realms\/.+\/protocol\/openid-connect\/auth/i);
  }

  // --- Lectures sémantiques ---
  async rowCount(): Promise<number> {
    return this.table().locator("tbody tr").count();
  }

  async totalCount(): Promise<number> {
    return parseFirstNumber((await this.totalCounter().innerText()).trim());
  }

  async expectListLoaded(): Promise<void> {
    await expect
      .poll(() => this.rowCount(), { timeout: 15000 })
      .toBeGreaterThan(0);
    await expect
      .poll(() => this.totalCount(), { timeout: 15000 })
      .toBeGreaterThan(0);
  }

  async expectAverageIqVisible(): Promise<void> {
    await expect(this.averageIqTag()).toBeVisible();
  }

  async expectResultsVisible(): Promise<void> {
    await expect(this.table()).toBeVisible();
  }

  /** Libellé de la première application listée (sert de donnée au protocole côté UI). */
  async firstRowLabel(): Promise<string> {
    const link = this.table().locator("tbody tr a").first();
    await expect(link).toBeVisible();
    return (await link.innerText()).trim();
  }

  // --- Actions de filtrage ---
  async submitFullTextSearch(text: string, expectedSuggestions?: number) {
    const input = this.page.locator("#app-search");
    await input.fill(text);
    if (expectedSuggestions !== undefined) {
      await expect(
        this.page
          .getByRole("listbox", { name: "Applications proposées" })
          .getByRole("option"),
      ).toHaveCount(expectedSuggestions);
    }
    await input.press("Enter");
    await waitForSearchParams(this.page, (params) => params.get("q") === text);
    await expect(input).toHaveValue(text);
    await expect(input).toHaveAccessibleDescription(
      /texte intégral par mots entiers/,
    );
    await expect(input).toHaveAttribute("aria-expanded", "false");
  }

  async saveSelection(name: string) {
    const button = this.byTestId("save-filter-button");
    await this.openAccordion("sidebar-accordion-saved-filters", button);
    await button.click();
    await this.page.getByRole("textbox", { name: /^Nom du filtre/ }).fill(name);
    await this.byTestId("confirm-save-filter-button").click();
    await expect(
      this.byTestId("saved-filters-list").getByRole("button", {
        name,
        exact: true,
      }),
    ).toBeVisible();
  }

  async restoreSelection(name: string) {
    await this.openAccordion(
      "sidebar-accordion-saved-filters",
      this.byTestId("save-filter-button"),
    );
    await this.byTestId("saved-filters-list")
      .getByRole("button", { name, exact: true })
      .click();
  }

  async removeSelection(name: string) {
    await this.openAccordion(
      "sidebar-accordion-saved-filters",
      this.byTestId("save-filter-button"),
    );
    const remove = this.page.getByRole("button", {
      name: "Supprimer le filtre " + name,
      exact: true,
    });
    this.page.once("dialog", (dialog) => dialog.accept());
    await remove.click();
    await expect(remove).toHaveCount(0);
  }

  async searchByLabel(value: string): Promise<void> {
    await this.openAccordion("sidebar-accordion-general", this.searchInput());
    await this.searchInput().fill(value);
    await expect(this.searchInput()).toHaveValue(value);
  }

  async expectSearchApplied(value: string): Promise<void> {
    await waitForSearchParams(
      this.page,
      (params) => params.get("search") === value,
    );
  }

  /**
   * Vérifie que le paramètre d'URL `tag` vaut exactement `tagValue` (FIC-21 : trajet clic sur un
   * tag de la fiche → navigation vers le catalogue). Ne revérifie PAS le filtrage réel des
   * résultats, déjà couvert par CSF-16 (`catalogue-filtres.md`/`.spec.ts`).
   */
  async expectTagParamEquals(tagValue: string): Promise<void> {
    await waitForSearchParams(
      this.page,
      (params) => params.get("tag") === tagValue,
    );
  }

  async resetFilters(): Promise<void> {
    await expect(this.resetButton()).toBeVisible();
    await this.resetButton().press("Enter");
    await expect(this.resetButton()).toHaveCount(0);
    await expect(
      this.sidebar().getByRole("heading", { name: "Filtres", exact: true }),
    ).toBeFocused();
    await waitForSearchParams(this.page, (params) => params.toString() === "");
  }

  async toggleMyApps(): Promise<void> {
    await expect(this.myAppsToggle()).toBeVisible();
    await this.myAppsToggle().click();
  }

  /** Attendre les résultats du filtre avant de comparer les compteurs (CAT-10). */
  async toggleMyAppsAndExpectApplied(): Promise<void> {
    const results = this.page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        response.request().method() === "GET" &&
        url.pathname === "/api/v2/applications" &&
        url.searchParams.get("myApplications") === "true"
      );
    });
    await this.toggleMyApps();
    await waitForSearchParams(
      this.page,
      (params) => params.get("myApplications") === "true",
    );
    const response = await results;
    expect([200, 304]).toContain(response.status());
    await response.finished();
    await expect(this.page.locator("#application-results")).toHaveAttribute(
      "aria-busy",
      "false",
    );
  }

  /** Active le filtre « Mes abonnements » et vérifie sa propagation dans l'URL (CAT-16). */
  async toggleSubscribedAppsAndExpectApplied(): Promise<void> {
    await expect(this.subscribedToggle()).toBeVisible();
    await this.subscribedToggle().click();
    await waitForSearchParams(
      this.page,
      (params) => params.get("subscribersEmail") === "true",
    );
  }

  private async openOtherActions(): Promise<void> {
    const toggle = this.byTestId("catalogue-other-actions");
    if ((await toggle.getAttribute("aria-expanded")) === "false") {
      await toggle.click();
    }
  }

  // --- Personnalisation des colonnes (CAT-17 : colonnes avancées MOA/MOE/Plateforme/Fournisseur) ---
  async openColumnCustomization(): Promise<void> {
    await this.customizeColumnsButton().click();
    await expect(this.columnsDialog()).toBeVisible();
  }

  async closeColumnCustomization(): Promise<void> {
    await this.byTestId("close-dialog-button").click();
    await expect(this.columnsDialog()).toBeHidden();
  }

  /** Une colonne est proposée dans la boîte de personnalisation (droit ColumnRead). */
  async expectColumnOptionAvailable(label: string): Promise<void> {
    await expect(
      this.columnsDialog().getByRole("checkbox", { name: label, exact: true }),
    ).toBeVisible();
  }

  /** Active une colonne via sa case dans la boîte de personnalisation. */
  async enableColumn(label: string): Promise<void> {
    await this.setColumnSelection(label, true);
  }

  async setColumnSelection(label: string, selected: boolean): Promise<void> {
    // Case DSFR : l'<input> est masqué et piloté par v-model → on clique le <label> interactif.
    const box = this.columnsDialog().getByRole("checkbox", {
      name: label,
      exact: true,
    });
    if ((await box.isChecked()) !== selected) {
      await this.columnsDialog().getByText(label, { exact: true }).click();
    }
    await expect(box).toBeChecked({ checked: selected });
  }

  /** L'en-tête de colonne est visible dans le tableau. */
  async expectColumnVisible(header: string): Promise<void> {
    await expect(
      this.page.getByRole("columnheader", { name: header, exact: true }),
    ).toBeVisible();
  }

  // --- Tri ---
  async sortByName(): Promise<void> {
    // "asc" est la valeur par défaut : l'appli omet `order` de l'URL quand on y revient
    // (ex. 2e clic desc -> asc), il faut donc normaliser l'absence de paramètre comme "asc".
    const currentOrder = this.currentSortOrder();
    await this.page.getByRole("columnheader", { name: /Nom/i }).click();
    await waitForSearchParams(this.page, (params) => {
      const newOrder = params.get("order") ?? "asc";
      return newOrder !== currentOrder;
    });
  }

  async sortByIq(): Promise<void> {
    await this.page.getByRole("columnheader", { name: /^IQ$/i }).click();
    await waitForSearchParams(
      this.page,
      (params) => params.get("sortBy") === "quality",
    );
  }

  /** Clic sur un en-tête de colonne et attend que l'URL reflète le `sortBy` attendu. */
  async sortByColumn(
    headerName: string,
    expectedSortBy: string,
  ): Promise<void> {
    await this.page
      .getByRole("columnheader", { name: headerName, exact: true })
      .click();
    await waitForSearchParams(
      this.page,
      (params) => params.get("sortBy") === expectedSortBy,
    );
  }

  currentSortOrder(): string {
    return new URL(this.page.url()).searchParams.get("order") ?? "asc";
  }

  async expectSortOrderChangedFrom(previous: string): Promise<void> {
    await waitForSearchParams(
      this.page,
      (params) => (params.get("order") ?? "asc") !== previous,
    );
  }

  // --- Pagination ---
  async setPageSize(value: string): Promise<void> {
    await this.table()
      .getByLabel("Résultats par page", { exact: true })
      .selectOption(value);
    await waitForSearchParams(
      this.page,
      (params) => params.get("pageSize") === value,
    );
  }

  async goToNextPage(): Promise<void> {
    const next = this.table().getByRole("button", { name: /^Page suivante/ });
    await expect(next).toBeEnabled();
    await next.click();
    await waitForSearchParams(
      this.page,
      (params) => params.get("page") === "1",
    );
  }

  async goToPrevPage(): Promise<void> {
    const prev = this.table().getByRole("button", { name: /^Page précédente/ });
    await expect(prev).toBeEnabled();
    await prev.click();
    await waitForSearchParams(
      this.page,
      (params) => (params.get("page") ?? "0") === "0",
    );
  }

  /** Les commandes de pagination gardent le focus, même devenues inactives aux bornes. */
  async expectPaginationKeepsFocus(): Promise<void> {
    const activateAndWaitForResults = async (
      button: Locator,
      key = "Enter",
    ) => {
      const responsePromise = this.page.waitForResponse(
        (response) =>
          response.request().method() === "GET" &&
          new URL(response.url()).pathname === "/api/v2/applications",
      );
      await button.press(key);
      const response = await responsePromise;
      // Firefox expose la revalidation HTTP 304 lors du retour à une page en cache.
      expect([200, 304]).toContain(response.status());
      await response.finished();
      await expect(this.page.locator("#application-results")).toHaveAttribute(
        "aria-busy",
        "false",
      );
    };
    const navigation = this.page.getByRole("navigation", {
      name: "Pagination",
      exact: true,
    });
    const first = navigation.getByRole("button", { name: /^Première page/ });
    const previous = navigation.getByRole("button", {
      name: /^Page précédente/,
    });
    const next = navigation.getByRole("button", { name: /^Page suivante/ });
    const last = navigation.getByRole("button", { name: /^Dernière page/ });
    const status = this.byTestId("pagination-page-status");
    await expect(last).toBeEnabled();
    await next.focus();
    await activateAndWaitForResults(next);
    await expect(status).toContainText(/Page 2 sur /);
    await expect(next).toBeFocused();
    await last.focus();
    await activateAndWaitForResults(last);
    await expect(last).toHaveAttribute("aria-disabled", "true");
    await expect(last).toBeFocused();
    const lastStatus = await status.textContent();
    await last.press("Enter");
    await expect(status).toHaveText(lastStatus!);
    await expect(last).toBeFocused();
    await previous.focus();
    await activateAndWaitForResults(previous, "Space");
    await expect(last).toHaveAttribute("aria-disabled", "false");
    await expect(previous).toBeFocused();
    await first.focus();
    await activateAndWaitForResults(first);
    await expect(first).toHaveAttribute("aria-disabled", "true");
    await expect(status).toContainText(/Page 1 sur /);
    await expect(first).toBeFocused();
    await first.press("Enter");
    await expect(first).toBeFocused();
    await expect(
      navigation.getByRole("button", { name: /^Page 1 sur / }),
    ).toHaveAttribute("aria-current", "page");
  }

  async expectMobileFiltersStayInFlow(): Promise<void> {
    const toggle = this.byTestId("sidebar-toggle");
    const filters = this.page.getByRole("complementary", { name: "Filtres" });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(filters).toBeHidden();
    await toggle.focus();
    await toggle.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(filters).toBeVisible();
    const panelBounds = await filters.boundingBox();
    const resultsBounds = await this.byTestId("main-content").boundingBox();
    expect(panelBounds).not.toBeNull();
    expect(resultsBounds).not.toBeNull();
    expect(resultsBounds!.y).toBeGreaterThanOrEqual(
      panelBounds!.y + panelBounds!.height,
    );
    // Sous macOS, WebKit utilise Option+Tab pour inclure les boutons natifs.
    const tabModifier =
      process.platform === "darwin" &&
      this.page.context().browser()?.browserType().name() === "webkit"
        ? "Alt+"
        : "";
    await toggle.press(`${tabModifier}Tab`);
    const firstFilter = filters.getByRole("button", {
      name: "Filtres sauvegardés",
    });
    await expect(this.resetButton()).toHaveCount(0);
    await expect(firstFilter).toBeFocused();
    await this.page.keyboard.press(`${tabModifier}Shift+Tab`);
    await expect(toggle).toBeFocused();
    await toggle.press("Space");
    await expect(filters).toBeHidden();
    await expect(toggle).toBeFocused();

    await toggle.click();
    await expect(filters).toBeVisible();
    await firstFilter.focus();
    await toggle.click();
    await expect(filters).toBeHidden();
    await expect(toggle).toBeFocused();

    await this.page.setViewportSize({ width: 1280, height: 900 });
    await expect(filters).toBeVisible();
    await firstFilter.focus();
    await this.page.setViewportSize({ width: 375, height: 900 });
    await expect(filters).toBeHidden();
    await expect(toggle).toBeFocused();
  }

  // --- Navigation vers la fiche ---
  /** Attend la fiche demandée plutôt que la première ligne encore issue de l'ancienne recherche. */
  async openApplication(applicationId: string, label: string): Promise<void> {
    const link = this.table().getByRole("link", { name: label, exact: true });
    await expect(link).toHaveAttribute(
      "href",
      `/applications/${applicationId}`,
    );
    await Promise.all([
      this.page.waitForURL(
        (url) =>
          url.pathname === `/applications/${applicationId}` ||
          url.pathname.startsWith(`/applications/${applicationId}/`),
      ),
      link.click(),
    ]);
  }

  async openFirstApplication(): Promise<void> {
    const link = this.table().locator("tbody tr:first-child a").first();
    await expect(link).toBeVisible();
    await Promise.all([
      this.page.waitForURL((url) =>
        /^\/applications\/[^/]+/.test(url.pathname),
      ),
      link.click(),
    ]);
  }

  // --- Filtres additionnels ---
  async filterByStatus(status: string): Promise<void> {
    const checkbox = this.statusCheckbox(status);
    await this.openAccordion("sidebar-accordion-status", checkbox);
    if (!(await checkbox.isChecked())) {
      await this.statusCheckboxLabel(status).click();
    }
    await expect(checkbox).toBeChecked();
    await waitForSearchParams(this.page, (p) =>
      (p.get("currentStatus__in") ?? "").split(",").includes(status),
    );
  }

  async removeStatus(status: string): Promise<void> {
    const checkbox = this.statusCheckbox(status);
    await this.openAccordion("sidebar-accordion-status", checkbox);
    await expect(checkbox).toBeChecked();
    await this.statusCheckboxLabel(status).click();
    await expect(checkbox).not.toBeChecked();
  }

  private statusCheckbox(status: string): Locator {
    return this.sidebar()
      .getByTestId("status-filter")
      .getByRole("checkbox", {
        name: STATUS_LABELS[status] ?? status,
        exact: true,
      });
  }

  private statusCheckboxLabel(status: string): Locator {
    return this.sidebar()
      .getByTestId("status-filter")
      .locator(`label[for="status-option-${status}"]`);
  }

  async filterByOrganization(value: string): Promise<void> {
    const input = this.sidebar().getByTestId("organization-filter-input");
    await this.openAccordion("sidebar-accordion-organization", input);
    await input.fill(value);
    await waitForSearchParams(this.page, (p) =>
      (p.get("organization") ?? "").includes(value),
    );
  }

  // --- Filtres résiduels (CSF) : tous reflétés dans l'URL (assertions déterministes) ---

  /** Filtre Qualité : borne IQ minimum puis maximum → params `iqGte` / `iqLte`. */
  async filterByQualityRange(min: number, max: number): Promise<void> {
    const minInput = this.byTestId("quality-filter-min");
    await this.openAccordion("sidebar-accordion-quality", minInput);
    await minInput.fill(String(min));
    await waitForSearchParams(this.page, (p) => p.get("iqGte") === String(min));
    await this.byTestId("quality-filter-max").fill(String(max));
    await waitForSearchParams(this.page, (p) => p.get("iqLte") === String(max));
  }

  // Les `DsfrCheckbox`/`DsfrCheckboxSet` n'exposent pas leur `data-testid` dans le DOM (contrairement
  // aux `DsfrInput`/`DsfrSelect`) → on cible ces cases par rôle/nom accessible, encapsulé dans le POM.

  // Cases DSFR : l'<input> est masqué et piloté par v-model (clic intercepté) → on clique le <label>
  // interactif, ciblé par son texte et encapsulé ici (cf. méthodologie POM, comme search/user-profile).

  /**
   * Filtre « Sans statut » : la case est **cochée par défaut** (`currentStatus__isNull` vaut `true`,
   * valeur par défaut omise de l'URL) ; la décocher pose `currentStatus__isNull=false` dans l'URL.
   */
  async toggleWithoutStatus(): Promise<void> {
    const label = this.sidebar()
      .locator("label")
      .filter({ hasText: "Sans statut" });
    await this.openAccordion("sidebar-accordion-status", label);
    await label.click();
    await waitForSearchParams(
      this.page,
      (p) => p.get("currentStatus__isNull") === "false",
    );
  }

  /** Filtre « Sans hébergement » → param `missingHosting`. */
  async filterMissingHosting(): Promise<void> {
    const label = this.sidebar()
      .locator("label")
      .filter({ hasText: "Sans hébergement" });
    await this.openAccordion("sidebar-accordion-hosting", label);
    await label.click();
    await waitForSearchParams(
      this.page,
      (p) => p.get("missingHosting") === "true",
    );
  }

  /** Filtre Priorité de redémarrage : coche une priorité (ex. `R0`) → param `priorityRestart`. */
  async filterByPriorityRestart(value: string): Promise<void> {
    const label = this.sidebar()
      .locator("label")
      .filter({ hasText: new RegExp(`^${value}\\b`) });
    await this.openAccordion("sidebar-accordion-general", label);
    await label.click();
    await waitForSearchParams(this.page, (p) =>
      (p.get("priorityRestart") ?? "").includes(value),
    );
  }

  /**
   * Filtre Conformité : positionne un critère (ex. `rgaa`) sur « Présent » ou « Absent » →
   * params `compliancePresent__in` / `complianceAbsent__in`.
   */
  async setComplianceState(
    criterion: string,
    state: "present" | "absent",
  ): Promise<void> {
    const select = this.byTestId(`compliance-option-${criterion}`);
    await this.openAccordion("sidebar-accordion-compliance", select);
    await select.selectOption(state);
    const param =
      state === "present" ? "compliancePresent__in" : "complianceAbsent__in";
    await waitForSearchParams(this.page, (p) =>
      (p.get(param) ?? "").split(",").includes(criterion),
    );
  }

  /** Filtre Email acteur → param `actorEmail`. */
  async filterByActorEmail(email: string): Promise<void> {
    const input = this.byTestId("actor-email-filter-input");
    await this.openAccordion("sidebar-accordion-organization", input);
    await input.fill(email);
    await waitForSearchParams(this.page, (p) => p.get("actorEmail") === email);
  }

  /** Sélectionne une option spéciale du filtre acteur (`missingMoa` / `missingMoe`). */
  async selectActorOption(value: "missingMoa" | "missingMoe"): Promise<void> {
    const select = this.byTestId("actor-filter-select");
    await this.openAccordion("sidebar-accordion-organization", select);
    await select.selectOption(value);
    await waitForSearchParams(this.page, (p) => p.get(value) === "true");
  }

  /** Filtre Source de données → param `dataSourceName`. */
  async filterByDataSource(name: string): Promise<void> {
    const input = this.byTestId("application-filter-data-source-name");
    await this.openAccordion("sidebar-accordion-donnees", input);
    await input.fill(name);
    await waitForSearchParams(this.page, (p) =>
      name ? p.get("dataSourceName") === name : !p.has("dataSourceName"),
    );
  }

  /** Filtre Lien externe → param `link`. */
  async filterByExternalLink(link: string): Promise<void> {
    const input = this.byTestId("application-filter-link");
    await this.openAccordion("sidebar-accordion-general", input);
    await input.fill(link);
    await waitForSearchParams(this.page, (p) => p.get("link") === link);
  }

  // --- Filtres résiduels data-dépendants (compléments) ---

  private optionValues(testId: string): Promise<string[]> {
    return this.byTestId(testId)
      .locator("option")
      .evaluateAll((opts) => opts.map((o) => (o as HTMLOptionElement).value));
  }

  /** Valeurs réelles du select « type d'acteur » (hors « Tous » / MOA / MOE), après chargement async. */
  async actorTypeOptionValues(): Promise<string[]> {
    const select = this.byTestId("actor-filter-select");
    await this.openAccordion("sidebar-accordion-organization", select);
    const real = (vals: string[]) =>
      vals.filter((v) => v && v !== "missingMoa" && v !== "missingMoe");
    await expect
      .poll(
        async () => real(await this.optionValues("actor-filter-select")).length,
        {
          timeout: 8000,
        },
      )
      .toBeGreaterThan(0)
      .catch(() => {});
    return real(await this.optionValues("actor-filter-select"));
  }

  /** Filtre par un type d'acteur (valeur d'option) → param `actorType`. */
  async filterByActorType(optionValue: string): Promise<void> {
    const select = this.byTestId("actor-filter-select");
    await this.openAccordion("sidebar-accordion-organization", select);
    await select.selectOption(optionValue);
    await waitForSearchParams(this.page, (p) => !!p.get("actorType"));
  }

  /** Valeurs réelles du select « fournisseur d'hébergement » (hors « Tous »), après chargement async. */
  async hostingProviderOptionValues(): Promise<string[]> {
    const select = this.byTestId("hosting-provider-select");
    await this.openAccordion("sidebar-accordion-hosting", select);
    await expect
      .poll(
        async () =>
          (await this.optionValues("hosting-provider-select")).filter(Boolean)
            .length,
        { timeout: 8000 },
      )
      .toBeGreaterThan(0)
      .catch(() => {});
    return (await this.optionValues("hosting-provider-select")).filter(Boolean);
  }

  /** Filtre par fournisseur d'hébergement → param `hostingProvider`. */
  async filterByHostingProvider(value: string): Promise<void> {
    const select = this.byTestId("hosting-provider-select");
    await this.openAccordion("sidebar-accordion-hosting", select);
    await select.selectOption(value);
    await waitForSearchParams(
      this.page,
      (p) => p.get("hostingProvider") === value,
    );
  }

  /** Filtre par tag (autocomplete) → param `tag`. */
  async filterByTag(tagName: string): Promise<void> {
    const tagSearch = this.byTestId("search-tags");
    await this.openAccordion("sidebar-accordion-general", tagSearch);
    await tagSearch.getByRole("combobox").fill(tagName);
    await this.page
      .getByRole("listbox", { name: "Tags proposés" })
      .getByRole("option")
      .filter({ hasNotText: "Aucun résultat" })
      .first()
      .click();
    await waitForSearchParams(this.page, (p) => !!p.get("tag"));
  }

  /** Filtre par direction de métier (suggestion) → param `businessDivisionId`. */
  async filterByBusinessDivision(label: string): Promise<void> {
    const input = this.byTestId("business-division-suggestions-input");
    await this.openAccordion("sidebar-accordion-portfolio", input);
    await input.locator("input").fill(label);
    const list = this.sidebar().getByTestId("suggestions-list");
    await expect(list).toBeVisible();
    await list.locator('[data-testid^="suggestion-item-"]').first().click();
    await waitForSearchParams(this.page, (p) => !!p.get("businessDivisionId"));
  }

  /** Filtre par relation : choisit une application cible (suggestion) → param `relationAppId`. */
  async filterByRelationTarget(query: string): Promise<void> {
    const input = this.byTestId("relation-suggestions-input");
    await this.openAccordion("sidebar-accordion-relations", input);
    await input.locator("input").fill(query);
    const list = this.sidebar().getByTestId("suggestions-list");
    await expect(list).toBeVisible();
    await list.locator('[data-testid^="suggestion-item-"]').first().click();
    await waitForSearchParams(this.page, (p) => !!p.get("relationAppId"));
  }

  async selectRelationTarget(label: string, id: string): Promise<void> {
    const group = this.byTestId("relation-suggestions-input");
    await this.openAccordion("sidebar-accordion-relations", group);
    await group.getByRole("combobox").fill(label);
    await group.getByTestId(`suggestion-item-${id}`).click();
    await waitForSearchParams(this.page, (p) => p.get("relationAppId") === id);
  }

  async clearRelationTarget(label: string): Promise<void> {
    const group = this.byTestId("relation-suggestions-input");
    await this.openAccordion("sidebar-accordion-relations", group);
    const tag = group.locator(".fr-tag--dismiss");
    await expect(tag).toContainText(label);
    await tag.click();
    await waitForSearchParams(this.page, (p) => !p.has("relationAppId"));
  }

  async setRelationMode(
    field: string,
    mode: "INCLUDE" | "EXCLUDE" | "NEUTRAL",
  ): Promise<void> {
    const select = this.byTestId(`relation-${field}-select`);
    await this.openAccordion("sidebar-accordion-relations", select);
    await select.selectOption(mode);
    await expect(select).toHaveValue(mode);
  }

  /** La recherche de relations peut se terminer entièrement au clavier. */
  async filterByRelationTargetKeyboard(
    query: string,
    expectedId: string,
  ): Promise<void> {
    const group = this.byTestId("relation-suggestions-input");
    await this.openAccordion("sidebar-accordion-relations", group);
    const input = group.getByRole("combobox");
    await input.fill(query);
    const list = group.getByRole("listbox");
    await expect(list.getByRole("option").first()).toBeVisible();
    await input.press("ArrowDown");
    const selectedId = await list
      .getByRole("option")
      .first()
      .getAttribute("id");
    if (!selectedId)
      throw new Error("La suggestion n'a pas d'identifiant accessible.");
    await expect(input).toHaveAttribute("aria-activedescendant", selectedId);
    await input.press("Escape");
    await expect(input).toHaveAttribute("aria-expanded", "false");
    await expect(input).toHaveValue(query);
    await input.press("ArrowDown");
    await input.press("Enter");
    await waitForSearchParams(
      this.page,
      (params) => params.get("relationAppId") === expectedId,
    );
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute("aria-expanded", "false");
  }

  /** Replie puis ré-affiche la sidebar des filtres via son bouton de bascule. */
  async toggleSidebarTwice(): Promise<void> {
    const initiallyVisible = await this.sidebar().isVisible();
    await this.byTestId("sidebar-toggle").click();
    await expect(this.sidebar()).toBeVisible({ visible: !initiallyVisible });
    await this.byTestId("sidebar-toggle").click();
    await expect(this.sidebar()).toBeVisible({ visible: initiallyVisible });
  }

  /** Vérifie qu'un paramètre d'URL a été retiré (ex. bascule présent → absent). */
  expectParamAbsent(...names: string[]): void {
    const params = new URL(this.page.url()).searchParams;
    for (const name of names) {
      if (params.has(name))
        throw new Error(
          `Paramètre d'URL inattendu (devrait être absent): ${name}`,
        );
    }
  }

  /** Vérifie que tous les paramètres de filtre attendus coexistent dans l'URL. */
  expectParamsPresent(...names: string[]): void {
    const params = new URL(this.page.url()).searchParams;
    for (const name of names) {
      if (!params.has(name))
        throw new Error(`Paramètre d'URL manquant: ${name}`);
    }
  }

  // --- Affichage responsive : les colonnes et commandes restent dans le même tableau. ---
  async expectTableViewOnDesktop(): Promise<void> {
    await this.page.setViewportSize({ width: 1280, height: 900 });
    await expect(this.table()).toBeVisible();
  }

  async expectTableContentAtCompactWidths(): Promise<void> {
    const table = this.table();
    await expect(table.locator("tbody tr a").first()).toBeVisible();
    const columns = await table.locator("thead th").allTextContents();
    const firstRow = table.locator("tbody tr").first().locator("td");
    const values = await firstRow.allTextContents();

    // 720 CSS px correspond aussi au repli observé lors du zoom natif à 200 %.
    for (const width of [320, 720]) {
      await this.page.setViewportSize({ width, height: 900 });
      await expect(table).toBeVisible();
      await expect(table.locator("thead th")).toHaveText(columns);
      await expect(firstRow).toHaveText(values);
      const scrollContainer = table.locator(
        '[data-pc-section="tablecontainer"]',
      );
      await expect(scrollContainer).toHaveAttribute("tabindex", "0");
      await expect(scrollContainer).toHaveAttribute("role", "region");
      await scrollContainer.focus();
      const beforeScroll = await scrollContainer.evaluate(
        (element) => element.scrollLeft,
      );
      // WebKit sur macOS peut ignorer la flèche si elle est relâchée avant le premier rendu.
      await scrollContainer.press("ArrowRight", { delay: 100 });
      await expect
        .poll(() => scrollContainer.evaluate((element) => element.scrollLeft))
        .toBeGreaterThan(beforeScroll);
      expect(
        await this.page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width + 1);
    }

    const iq = table.getByRole("button", { name: "IQ", exact: true });
    await iq.press("Enter");
    await waitForSearchParams(
      this.page,
      (params) => params.get("sortBy") === "quality",
    );
    await expect(iq).toBeFocused();
  }

  // --- État vide (CAT-14) ---
  async expectEmptyState(): Promise<void> {
    // D'abord attendre que le filtre ramène le total à 0 (sinon la table montre encore l'ancien jeu).
    await expect.poll(() => this.totalCount(), { timeout: 15000 }).toBe(0);
    await expect(this.table()).toContainText(/Aucune donnée ne correspond/i);
  }

  // --- Signalement global (SIG-01) ---
  async submitGlobalReport(description: string): Promise<void> {
    await this.byTestId("report-missing-app").click();
    await expect(this.byTestId("report-modal")).toBeVisible();
    await this.byTestId("report-description").fill(description);
    await this.byTestId("report-submit-btn").click();
    await this.expectToaster(/Merci pour votre signalement/i);
  }

  // --- Export Excel (CAT-15) : renvoie le téléchargement déclenché ---
  async exportExcel({ mobile = false }: { mobile?: boolean } = {}) {
    await this.openOtherActions();
    const [download] = await Promise.all([
      this.page.waitForEvent("download"),
      this.byTestId(
        mobile ? "application-export-btn-mobile" : "application-export-btn",
      ).click(),
    ]);
    return download;
  }

  async exportExcelView() {
    await this.openOtherActions();
    const [download] = await Promise.all([
      this.page.waitForEvent("download"),
      this.byTestId("application-export-view-btn").click(),
    ]);
    return download;
  }

  async expectExcelExport(available: boolean, mobile = false): Promise<void> {
    const desktopButton = this.byTestId("application-export-btn");
    const mobileButton = this.byTestId("application-export-btn-mobile");
    if (!available) {
      await expect(desktopButton).toHaveCount(0);
      await expect(mobileButton).toHaveCount(0);
      await expect(this.byTestId("application-export-view-btn")).toHaveCount(0);
      return;
    }
    await this.openOtherActions();
    const button = mobile ? mobileButton : desktopButton;
    await expect(button).toBeEnabled();
    await expect(button).toBeVisible();
    await expect(mobile ? desktopButton : mobileButton).toBeHidden();
    await expect(button.getByText("Bêta", { exact: true })).toHaveCount(0);
    await expect(button).not.toHaveAccessibleName(/bêta/i);
  }

  async exportHtml() {
    await this.openOtherActions();
    const [download] = await Promise.all([
      this.page.waitForEvent("download"),
      this.byTestId("applications-export-html-btn").click(),
    ]);
    return download;
  }

  async expectHtmlBetaExport(available: boolean): Promise<void> {
    const button = this.byTestId("applications-export-html-btn");
    if (!available) {
      await expect(button).toHaveCount(0);
      return;
    }
    await this.openOtherActions();
    await expect(button).toBeVisible();
    await expect(button).toBeEnabled();
    await expect(button.getByText("Bêta", { exact: true })).toBeVisible();
    await expect(button).toHaveAccessibleName(/fonctionnalité bêta/i);
  }

  /** Une délégation retirée après rendu est relue avant de lancer le téléchargement. */
  async expectExcelRevocationBeforeDownload(mobile = false): Promise<void> {
    await this.expectExportRevocationBeforeDownload("excel", mobile);
  }

  async expectHtmlRevocationBeforeDownload(): Promise<void> {
    await this.expectExportRevocationBeforeDownload("html");
  }

  private async expectExportRevocationBeforeDownload(
    format: "excel" | "html",
    mobile = false,
  ): Promise<void> {
    await this.openOtherActions();
    const button = this.byTestId(
      format === "excel"
        ? mobile
          ? "application-export-btn-mobile"
          : "application-export-btn"
        : "applications-export-html-btn",
    );
    await expect(button).toBeVisible();
    let exportRequests = 0;
    let downloads = 0;
    const onRequest = (req: import("@playwright/test").Request) => {
      if (
        new URL(req.url()).pathname === `/api/v2/applications/export/${format}`
      )
        exportRequests++;
    };
    const onDownload = () => {
      downloads++;
    };
    this.page.on("request", onRequest);
    this.page.on("download", onDownload);
    try {
      const [response] = await Promise.all([
        this.page.waitForResponse(
          (res) =>
            new URL(res.url()).pathname === "/api/v2/users/me" &&
            res.request().method() === "GET",
        ),
        button.click(),
      ]);
      expect(response.ok()).toBe(true);
      // Retirer BetaFeatures bloque HTML ; Excel reste autorisé avec DataExport.
      await this.expectExcelExport(format === "html", mobile);
      await this.expectHtmlBetaExport(false);
      expect(exportRequests).toBe(0);
      expect(downloads).toBe(0);
    } finally {
      this.page.off("request", onRequest);
      this.page.off("download", onDownload);
    }
  }

  // --- Interne ---
  private async openAccordion(
    accordionTestId: string,
    content: Locator,
  ): Promise<void> {
    if (!(await this.sidebar().isVisible())) {
      await this.byTestId("sidebar-toggle").click();
      await expect(this.sidebar()).toBeVisible();
    }
    if (await content.isVisible()) return;

    const trigger = this.sidebar()
      .getByTestId(accordionTestId)
      .getByRole("button")
      .first();
    await expect(trigger).toBeVisible();
    const panelId = await trigger.getAttribute("aria-controls");
    if (panelId) {
      const panel = this.page.locator(`#${panelId}`);
      if (!(await panel.isVisible())) {
        await trigger.click();
        await expect(panel).toBeVisible();
      }
    } else {
      await trigger.click();
    }
    await expect(content).toBeVisible();
  }
}
