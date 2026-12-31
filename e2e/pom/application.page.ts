import { expect, type Locator } from "@playwright/test";
import { BasePage } from "./base.page";

/** Identifiants d'onglet de la fiche (= `tabId`, aussi segment d'URL). */
export type AppTab =
  | "tab-infos"
  | "tab-data"
  | "tab-links"
  | "tab-compliances"
  | "tab-actors"
  | "tab-relations"
  | "tab-statuses"
  | "tab-reports"
  | "tab-modifications"
  | "tab-quality"
  | "tab-technologies";

/** Page Object — Fiche application (`/applications/:id/:tab?`). */
export class ApplicationPage extends BasePage {
  async expectNamedValidationErrors(
    form: "application" | "label" | "link" | "dima",
    keyboard: boolean,
  ): Promise<void> {
    const submit = async (testId: string) => {
      const button = this.byTestId(testId);
      await expect(button).toBeEnabled();
      if (keyboard) {
        await button.focus();
        await button.press("Enter");
      } else await button.click();
    };
    const error = async (field: Locator, message: string) => {
      await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(field).toHaveAccessibleDescription(message);
      const id = await field.getAttribute("aria-describedby");
      expect(id).toBeTruthy();
      await expect(this.page.locator(`[id="${id}"]`)).toBeVisible();
    };
    if (form === "application") {
      await this.openInfoEdit();
      const name = this.byTestId("application-label");
      await name.fill("");
      await submit("application-submit-btn");
      await error(name, "Le nom de l'application est obligatoire.");
      await expect(name).toBeFocused();
    } else if (form === "label") {
      await this.byTestId("info-add-label-btn").click();
      await submit("label-submit-btn");
      const value = this.byTestId("label-value-input");
      await error(value, "Veuillez compléter le champ : Valeur");
      await expect(value).toBeFocused();
    } else if (form === "link") {
      await this.openTab("tab-links");
      await this.byTestId("link-add-btn").click();
      await submit("link-submit-btn");
      const type = this.byTestId("link-type-select").and(
        this.page.locator("select"),
      );
      const url = this.byTestId("link-url-input");
      await error(type, "Veuillez compléter le champ : Type de lien");
      await error(url, "Veuillez compléter le champ : URL");
      await error(
        this.byTestId("link-description-input"),
        "Veuillez compléter le champ : Description",
      );
      await expect(type).toBeFocused();
      await type.selectOption("documentation");
      await this.byTestId("link-description-input").fill("Documentation");
      await url.fill("pas-une-url");
      await submit("link-submit-btn");
      await error(url, "Veuillez saisir une URL valide dans le champ : URL");
      await expect(url).toBeFocused();
    } else {
      await this.openTab("tab-compliances");
      await this.openComplianceEdit(
        "Délai d'Indisponibilité Maximale Admissible (DIMA)",
      );
      await submit("compliance-submit-btn");
      const duration = this.byTestId("compliance-dima-duration").and(
        this.page.locator("select"),
      );
      await error(
        duration,
        "Veuillez compléter le champ : Durée d'interruption maximale",
      );
      await expect(duration).toBeFocused();
    }
  }

  private async confirmActorEdit(
    button: Locator,
    firstname: string,
    lastname: string,
  ): Promise<void> {
    const confirmation = this.page
      .waitForEvent("dialog")
      .then(async (dialog) => {
        try {
          expect(dialog.type()).toBe("confirm");
          expect(dialog.message()).toContain(
            "Confirmer la modification des coordonnées de cet acteur ?",
          );
          expect(dialog.message()).toContain(`${firstname} ${lastname}`);
        } catch (error) {
          await dialog.dismiss();
          throw error;
        }
        await dialog.accept();
      });
    await Promise.all([confirmation, button.click()]);
  }

  private currentId = "";

  private root = () => this.byTestId("application-profile");
  // Wrapper stable de l'onglet (DsfrTabContent), visible uniquement quand l'onglet est actif.
  // On ne cible PAS `application-tab-component-*` : ce composant est monté en lazy via
  // `<component :is>` et le data-testid n'atterrit pas toujours sur son nœud racine.
  private tabContent = (tab: AppTab) =>
    this.byTestId(`application-tab-content-${tab}`);

  // --- Navigation ---
  async open(id: string, tab?: AppTab): Promise<void> {
    this.currentId = id;
    await this.goto(`/applications/${id}${tab ? `/${tab}` : ""}`);
    await expect(this.root()).toBeVisible();
    if (tab) await this.expectTabActive(tab);
  }

  async expectAccessDenied(id: string, scope: string): Promise<void> {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        (res) =>
          res.request().method() === "GET" &&
          new URL(res.url()).pathname === `/api/v2/applications/${id}`,
      ),
      this.goto(`/applications/${id}/tab-infos`),
    ]);
    expect(response.status()).toBe(403);
    await expect(this.byTestId("application-scope")).toContainText(scope);
    await expect(this.byTestId("application-error")).toContainText(
      "Accès refusé",
    );
    await expect(this.root()).toHaveCount(0);
    await expect(this.byTestId("application-metadata-highlight")).toHaveCount(
      0,
    );
  }

  async openTab(tab: AppTab): Promise<void> {
    await this.goto(`/applications/${this.currentId}/${tab}`);
    await this.expectTabActive(tab);
  }

  async returnToCatalogue(expected: string, changeTab = false): Promise<void> {
    if (changeTab) {
      await this.tabButton("Liens").click();
      await this.expectTabActive("tab-links");
    }
    const link = this.page.getByRole("link", {
      name: "Retour à la liste des applications",
    });
    await expect(link).toHaveAttribute("href", expected);
    const back = await link.boundingBox();
    const title = await this.byTestId("application-title").boundingBox();
    // Le lien en ligne peut finir sur un demi-pixel selon la police du navigateur.
    const gap = title!.y - (back!.y + back!.height);
    expect(Math.abs(gap - 16)).toBeLessThanOrEqual(1);
    await link.focus();
    await expect(link).toBeFocused();
    await link.press("Enter");
    await expect(this.page).toHaveURL(expected);
  }

  async expectLoaded(): Promise<void> {
    await expect(this.root()).toBeVisible();
  }

  async expectProductBetaExports(available: boolean): Promise<void> {
    for (const format of ["html", "powerpoint"]) {
      const button = this.byTestId(`application-export-${format}-btn`);
      if (!available) {
        await expect(button).toHaveCount(0);
        continue;
      }
      await expect(button).toBeVisible();
      await expect(button.getByText("Bêta", { exact: true })).toBeVisible();
      await expect(button).toHaveAccessibleName(/Bêta/i);
    }
  }

  /** Téléchargement réel depuis le bouton de la fiche, sans intercepter la route d'export. */
  async exportProduct(format: "html" | "powerpoint") {
    const button = this.byTestId(`application-export-${format}-btn`);
    await expect(button).toBeVisible();
    const [download] = await Promise.all([
      this.page.waitForEvent("download"),
      button.click(),
    ]);
    await expect(button).toHaveAttribute("aria-busy", "false");
    return download;
  }

  async expectProductExportEnabled(
    format: "html" | "powerpoint",
  ): Promise<void> {
    const button = this.byTestId(`application-export-${format}-btn`);
    await expect(button).toBeEnabled();
    await expect(button).toHaveAttribute("aria-disabled", "false");
  }

  /** Échec et nouvelle tentative simulés : aucun export ni journal métier côté serveur. */
  async expectProductExportKeepsFocus(): Promise<void> {
    const button = this.byTestId("application-export-html-btn");
    let requestCount = 0;
    let releaseResponse!: () => void;
    const pendingResponse = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    await this.page.route(
      `**/api/v2/applications/${this.currentId}/export/html`,
      async (route) => {
        requestCount += 1;
        await pendingResponse;
        if (requestCount === 1) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({
              message: "Erreur simulée de qualification",
            }),
          });
        } else {
          await route.fulfill({
            status: 200,
            contentType: "text/html",
            body: '<!doctype html><html lang="fr"><title>Fiche de test</title><main><h1>Fiche de test</h1></main></html>',
          });
        }
      },
    );
    try {
      await button.press("Enter");
      await expect(button).toHaveAttribute("aria-busy", "true");
      await expect(button).toHaveAttribute("aria-disabled", "true");
      await expect(button).toBeFocused();
      await this.page.keyboard.press("Enter");
      releaseResponse();
      await expect(button).toHaveAttribute("aria-busy", "false");
      await expect(button).toBeFocused();
      await expect(
        this.page.getByRole("alert").filter({
          hasText:
            "Impossible d'exporter la fiche produit en HTML. Veuillez réessayer.",
        }),
      ).toBeVisible();
      expect(requestCount).toBe(1);

      const download = this.page.waitForEvent("download");
      await button.press("Enter");
      expect((await download).suggestedFilename()).toBe(
        `fiche-produit-${this.currentId}.html`,
      );
      await expect(button).toHaveAttribute("aria-busy", "false");
      await expect(button).toBeFocused();
      expect(requestCount).toBe(2);
    } finally {
      releaseResponse();
    }
  }

  async expectTabActive(tab: AppTab): Promise<void> {
    await expect(this.tabContent(tab)).toBeVisible();
    await expect.poll(() => new URL(this.page.url()).pathname).toContain(tab);
  }

  // Bouton d'onglet par son nom accessible : les onglets sans droits sont FILTRÉS du
  // rendu (`ApplicationOverview.onBeforeMount`), le bouton n'existe alors pas du tout.
  private tabButton = (title: string) =>
    this.page.getByRole("tab", { name: title });

  async expectTabButtonVisible(title: string): Promise<void> {
    await expect(this.tabButton(title)).toBeVisible();
  }

  async expectTabButtonAbsent(title: string): Promise<void> {
    await expect(this.tabButton(title)).toHaveCount(0);
  }

  // --- Tri dans les onglets ---

  /**
   * Clic sur un en-tête de colonne triable dans une table d'onglet, identifiée par son
   * `data-testid`. Attend que la table reste visible après le re-rendu (client-side ou lazy).
   */
  async sortTabColumn(tableTestId: string, headerName: string): Promise<void> {
    const table = this.byTestId(tableTestId);
    await expect(table).toBeVisible();
    await table
      .getByRole("columnheader", { name: headerName, exact: true })
      .click();
    await expect(table).toBeVisible();
  }

  /**
   * Tri dans l'onglet Acteurs : le wrapper `actor-tab` encapsule la table PrimeVue
   * (pas de `data-testid` standard sur la `<DataTable>` — cf. `data-test-id` avec tiret).
   * On localise le `columnheader` dans le scope du wrapper.
   */
  /**
   * Le tableau des acteurs effectivement affiché.
   *
   * Deux précautions, chacune constatée à l'usage :
   * - `actor-tab` ne porte QUE le bandeau de titre de l'onglet — le template d'`ActorTab` a
   *   plusieurs racines et la table est un frère, sous `actor-table` ; viser `actor-tab` revenait
   *   à chercher lignes et colonnes dans un conteneur qui n'en a aucune ;
   * - la fiche monte les rendus desktop et mobile, donc `actor-table` résout deux nœuds : on
   *   retient le visible, celui que l'utilisateur manipule.
   */
  private actorTable() {
    return this.byTestId("actor-table").filter({ visible: true }).first();
  }

  async sortActorColumn(headerName: string): Promise<void> {
    const wrapper = this.actorTable();
    await expect(wrapper).toBeVisible();
    await wrapper
      .getByRole("columnheader", { name: headerName, exact: true })
      .click();
    await expect(wrapper).toBeVisible();
  }

  /**
   * Tri dans l'onglet Modifications (lazy/server-side) : le clic déclenche un appel réseau.
   * On attend que le loader disparaisse (ou n'apparaisse pas) puis que la table soit visible.
   */
  async sortModificationsColumn(headerName: string): Promise<void> {
    const table = this.byTestId("modifications-table");
    await expect(table).toBeVisible();
    await table
      .getByRole("columnheader", { name: headerName, exact: true })
      .click();
    // Le loader peut apparaitre brievement, on attend la stabilisation de la table.
    await expect(table).toBeVisible({ timeout: 10000 });
  }

  // --- En-tête (titre + tags) ---
  // Seul le tag IQ est toujours rendu ; statut (`v-if statusDate`) et type (`v-if type`) sont
  // conditionnels selon les données → on ne les exige pas (robuste quel que soit le seed).
  async expectHeader(): Promise<void> {
    await expect(this.byTestId("application-title")).toBeVisible();
    await expect(this.byTestId("application-title")).not.toBeEmpty();
    await expect(this.byTestId("application-iq-tag")).toBeVisible();
  }

  // --- Onglets : vérifications sémantiques (table ou état vide, sans fuite de sélecteur) ---
  // `.first()` : certains onglets affichent à la fois un en-tête et un état vide (ex. acteurs) ;
  // on évite ainsi la violation du mode strict quand les deux nœuds coexistent.
  async expectActorsTabLoaded(): Promise<void> {
    await expect(
      this.actorTable().or(this.byTestId("actor-empty-state")).first(),
    ).toBeVisible();
  }

  async expectStatusesTabLoaded(): Promise<void> {
    await expect(
      this.byTestId("statuses-table")
        .or(this.byTestId("statuses-empty"))
        .first(),
    ).toBeVisible();
  }

  async expectCompliancesTabLoaded(): Promise<void> {
    await expect(
      this.byTestId("compliance-table")
        .or(this.byTestId("compliance-empty"))
        .first(),
    ).toBeVisible();
  }

  async expectLinksTabLoaded(): Promise<void> {
    await expect(
      this.byTestId("links-table").or(this.byTestId("links-empty")).first(),
    ).toBeVisible();
  }

  async expectQualityIndexVisible(): Promise<void> {
    await expect(this.byTestId("quality-index")).toBeVisible();
  }

  private async selectRelationsList(): Promise<void> {
    await this.tabContent("tab-relations")
      .getByRole("group", { name: "Vue des relations" })
      .getByText("Liste", { exact: true })
      .click();
  }

  async openRelationTarget(targetId: string): Promise<void> {
    const target = this.byTestId("relations-table")
      .getByTestId("relation-target-link")
      .and(this.page.locator(`a[href="/applications/${targetId}"]`));
    await target.click();
    await expect(this.page).toHaveURL(
      (url) => url.pathname === `/applications/${targetId}`,
    );
  }

  async expectCorrelationWith(
    targetId: string,
    targetLabel: string,
  ): Promise<void> {
    await this.selectRelationsList();
    const row = this.byTestId("relations-table")
      .locator("tbody tr")
      .filter({
        has: this.page.locator(`a[href="/applications/${targetId}"]`),
      });
    await expect(row).toHaveCount(1);
    await expect(
      row.getByRole("link", { name: targetLabel, exact: true }),
    ).toBeVisible();
    await expect(row).toContainText("Est corrélée à");
  }

  async expectCorrelationGraph(
    sourceLabel: string,
    targetLabel: string,
  ): Promise<void> {
    await this.tabContent("tab-relations")
      .getByRole("group", { name: "Vue des relations" })
      .getByText("Graphe", { exact: true })
      .click();
    const graph = this.tabContent("tab-relations").locator(
      ".graph-container svg",
    );
    await expect(graph).toBeVisible();
    const transcription = this.tabContent("tab-relations").getByTestId(
      "relations-graph-transcription",
    );
    const expectApplications = async () => {
      const nodes = graph.getByRole("link");
      await expect(nodes).toHaveCount(2);
      const applications = transcription.locator("ul").getByRole("link");
      await expect(applications).toHaveCount(2);
      const hrefs: string[] = [];
      for (const label of [sourceLabel, targetLabel]) {
        const application = transcription
          .locator("ul")
          .getByRole("link", { name: label, exact: true });
        await expect(application).toHaveCount(1);
        // Le nom accessible du nœud ajoute sa qualité de racine et son statut.
        const name = await application.evaluate((link) =>
          link.parentElement!.textContent!.trim().replace(/\s+/g, " "),
        );
        const node = graph.getByRole("link", {
          name,
          exact: true,
        });
        await expect(node).toHaveCount(1);
        await expect(node).toBeVisible();
        const href = await node.getAttribute("href");
        expect(href).toMatch(/^\/applications\/[^/]+$/);
        if (!href) throw new Error(`Lien absent pour « ${label} »`);
        hrefs.push(href);
        await expect(application).toHaveAttribute("href", href);
      }
      expect(new Set(hrefs).size).toBe(2);
      expect(hrefs).toContain(`/applications/${this.currentId}`);
      return hrefs;
    };
    const hrefs = await expectApplications();

    const expectRelation = async () => {
      const row = transcription.locator("tbody tr");
      await expect(row).toHaveCount(1);
      await expect(
        row.getByRole("cell", { name: "est corrélée à", exact: true }),
      ).toBeVisible();
      await expect(
        row.getByRole("cell", {
          name: "Réciproque, sans direction",
          exact: true,
        }),
      ).toBeVisible();
      const endpoints = row.getByRole("link");
      await expect(endpoints).toHaveCount(2);
      expect(
        await endpoints.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href")).sort(),
        ),
      ).toEqual([...hrefs].sort());
    };
    await expectRelation();

    const edge = graph.locator("line");
    await expect(edge).toHaveCount(1);
    await expect(edge).toHaveAttribute("stroke-dasharray", "12 4 2 4 2 4");
    await expect(edge).not.toHaveAttribute("marker-end", /./);
    const legend = this.tabContent("tab-relations").getByRole("checkbox", {
      name: "est corrélée à (tiret et deux points, sans flèche)",
      exact: true,
    });
    await expect(legend).toBeChecked();
    // Le filtre de légende doit masquer l'arête réellement rendue, puis la rétablir.
    const legendId = await legend.getAttribute("id");
    expect(legendId).toBeTruthy();
    const legendLabel = this.tabContent("tab-relations").locator(
      `label[for="${legendId}"]`,
    );
    await legendLabel.click();
    await expect(legend).not.toBeChecked();
    await expect(graph.locator("line")).toHaveCount(0);
    await expect(graph.getByRole("link")).toHaveCount(1);
    await expect(graph.getByRole("link")).toHaveAttribute(
      "href",
      `/applications/${this.currentId}`,
    );
    await expect(transcription.locator("tbody tr")).toHaveCount(0);
    await legendLabel.click();
    await expect(legend).toBeChecked();
    await expect(graph.locator("line")).toHaveCount(1);
    await expectApplications();
    await expectRelation();
  }

  // --- Onglet Informations générales (FIC-02) ---
  async expectInfosTabLoaded(): Promise<void> {
    await expect(this.byTestId("informations-generales")).toBeVisible();
    await expect(this.byTestId("info-description")).toBeVisible();
  }

  // Le bouton d'édition est toujours rendu mais `:disabled` selon le droit d'écriture
  // (canEditBase = AppWrite OU AppWritePriority).
  /** Le bouton d'édition des infos est actif (droit d'écriture) — PRM-10. */
  async expectInfoEditAvailable(): Promise<void> {
    await expect(this.byTestId("info-edit-btn")).toBeEnabled();
  }

  /** Le bouton d'édition des infos est désactivé (Lecteur sans droit) — PRM-09. */
  async expectInfoEditDisabled(): Promise<void> {
    await expect(this.byTestId("informations-generales")).toBeVisible();
    await expect(this.byTestId("info-edit-btn")).toBeDisabled();
  }

  // --- Tags cliquables de l'onglet infos (FIC-21, #1967) ---
  // ATTENTION collision de `data-testid` : `info-tags` est AUSSI utilisé par
  // `TagSearchSelect.vue` (modale d'édition de la fiche ET sidebar de filtres de la page de
  // recherche). On scope donc TOUJOURS ce locator à l'intérieur du conteneur
  // `informations-generales` de l'onglet infos — jamais un `byTestId("info-tags")` global, qui
  // pourrait remonter un faux positif hors de cette vue (mode strict Playwright en plus).
  private infoTagLink(tagValue: string): Locator {
    // Correspondance exacte (regex ancrée) : un tag peut être préfixe d'un autre (cf. pattern
    // déjà utilisé pour les lignes email dans `admin.page.ts`).
    const escaped = tagValue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return this.byTestId("informations-generales")
      .getByTestId("info-tags")
      .getByTestId("info-tag-link")
      .filter({ hasText: new RegExp(`^${escaped}$`) });
  }

  /**
   * Clique sur le tag `tagValue` de l'onglet infos et attend la navigation vers le catalogue
   * filtré par ce tag (`/recherche-application?tag=...`) — FIC-21.
   */
  async clickInfoTag(tagValue: string): Promise<void> {
    const link = this.infoTagLink(tagValue);
    await expect(link).toBeVisible();
    await Promise.all([
      this.page.waitForURL(/\/recherche-application\?/),
      link.click(),
    ]);
  }

  // --- Carte Dette technique sur l'onglet Infos (FIC-15, ticket #1900) ---
  /**
   * La carte dette technique affiche le libellé « Maîtrise des coûts » (renommé depuis
   * « Maturité des coûts ») et ne présente plus l'ancien libellé.
   */
  async expectCostContainmentLabel(): Promise<void> {
    const card = this.byTestId("info-technical-debt");
    await expect(card).toBeVisible();
    await expect(card.getByText("Maîtrise des coûts")).toBeVisible();
    await expect(card.getByText("Maturité des coûts")).toHaveCount(0);
  }

  /** Le badge « Maîtrise des coûts » affiche « Non notée » quand le score est `null` (FIC-16, #1900). */
  async expectCostContainmentNotRated(): Promise<void> {
    await expect(this.byTestId("costContainment-badge")).toContainText(
      "Non notée",
    );
  }

  // --- Axe RGAA, section dédiée en bas de l'onglet conformités (FIC-06) ---
  async expectRgaaSectionVisible(): Promise<void> {
    await expect(this.page.getByText(/Conformités RGAA/i)).toBeVisible();
    await expect(
      this.byTestId("rgaa-empty").or(this.byTestId("rgaa-add-btn")).first(),
    ).toBeVisible();
  }

  // --- Onglet Sources de données (FIC-09, DAT) ---
  async expectDataSourcesTabLoaded(): Promise<void> {
    await expect(this.byTestId("data-application-table")).toBeVisible();
  }

  /** Nombre de lignes de données dans l'onglet Sources de données. */
  dataRowCount(): Promise<number> {
    return this.byTestId("data-application-table").locator("tbody tr").count();
  }

  /** Ouvre le détail de la 1ʳᵉ donnée (clic sur le bouton de nom) et attend la page de détail (DAT). */
  async openFirstDataDetail(): Promise<void> {
    await this.byTestId("data-application-table")
      .locator("tbody")
      .getByRole("button")
      .first()
      .click();
    await expect(this.page).toHaveURL(/\/applications\/[^/]+\/data\/[^/]+/);
  }

  // --- Onglet Signalements de l'application (FIC-13) ---
  async expectReportsTabLoaded(): Promise<void> {
    await expect(this.byTestId("reports-table")).toBeVisible();
  }

  /** Soumet un signalement depuis l'onglet signalements de la fiche (SIG-02). */
  async submitReportFromApp(description: string): Promise<void> {
    await this.byTestId("reports-report-issue").click();
    await this.byTestId("report-issue-textarea").fill(description);
    await this.byTestId("report-issue-submit-btn").click();
    await this.expectToaster(/prise en compte|proposition/i);
  }

  // --- Onglet Modifications / historique (FIC-14, HIS-11) ---
  async expectModificationsTabLoaded(): Promise<void> {
    await expect(this.byTestId("modifications-table")).toBeVisible();
  }

  async latestModificationPathByAuthor(author: string): Promise<string> {
    const row = this.byTestId("modifications-table")
      .getByRole("row")
      .filter({
        has: this.page.getByRole("cell", {
          name: "Modification des informations générales",
          exact: true,
        }),
      })
      .first();
    await expect(
      row.getByRole("cell", { name: author, exact: true }),
    ).toBeVisible();
    return row
      .getByTestId("modifications-see-more-button")
      .evaluate((link: HTMLAnchorElement) => link.pathname);
  }

  /** Nombre de boutons « Voir plus » de l'onglet Modifications (0 si aucune modification). */
  modificationsSeeMoreCount(): Promise<number> {
    return this.byTestId("modifications-see-more-button").count();
  }

  /** Ouvre le détail de la 1ʳᵉ modification depuis l'onglet et attend la page de détail (HIS-11). */
  async openFirstModificationDetail(): Promise<void> {
    await this.byTestId("modifications-see-more-button").first().click();
    await expect(this.page).toHaveURL(/\/metadatas\//);
  }

  // --- Abonnement (bouton sans data-testid → ciblé par nom accessible, encapsulé ici) ---
  private subscribeButton(): Locator {
    return this.root().getByRole("button", { name: /S'abonner|Abonné/i });
  }

  async isSubscribed(): Promise<boolean> {
    return /Abonné/i.test((await this.subscribeButton().innerText()).trim());
  }

  /** S'abonne si ce n'est pas déjà le cas (idempotent). */
  async subscribe(): Promise<void> {
    if (!(await this.isSubscribed())) {
      await this.subscribeButton().click();
      await expect(this.subscribeButton()).toHaveText(/Abonné/i);
    }
  }

  /** Se désabonne si abonné (idempotent). */
  async unsubscribe(): Promise<void> {
    if (await this.isSubscribed()) {
      await this.subscribeButton().click();
      await expect(this.subscribeButton()).toHaveText(/S'abonner/i);
    }
  }

  async expectSubscribed(): Promise<void> {
    await expect(this.subscribeButton()).toHaveText(/Abonné/i);
  }

  /** Copie le lien de la fiche et vérifie le toast de confirmation (FIC-12). */
  async copyLinkAndExpectToast(): Promise<void> {
    // Autorise l'écriture presse-papier (best-effort : certains navigateurs ne la supportent pas).
    await this.page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"])
      .catch(() => {});
    await this.byTestId("application-copy-link-btn").click();
    await this.expectToaster(/Lien copié dans le presse-papier/i);
  }

  // --- Conformités : éco-conception & homologation (#1825, CMP-*) ---
  // Libellés de ligne du tableau des conformités (`labels` du composant).
  private static readonly HOMOLOGATION_LABEL = "Homologation";
  private static readonly ECO_INDEX_LABEL = "Écoconception";

  /** Ligne du tableau des conformités correspondant à un type (ciblée par son libellé). */
  private complianceRow(label: string): Locator {
    return this.byTestId("compliance-table")
      .locator("tbody tr")
      .filter({ hasText: label });
  }

  async expectHomologationReadOnly(): Promise<void> {
    await expect(
      this.complianceRow(ApplicationPage.HOMOLOGATION_LABEL).getByTestId(
        "compliance-edit-btn",
      ),
    ).toBeDisabled();
  }

  /** Ouvre le formulaire d'édition d'une conformité depuis sa ligne. */
  private async openComplianceEdit(label: string): Promise<void> {
    await this.complianceRow(label).getByTestId("compliance-edit-btn").click();
    await expect(this.byTestId("compliance-form-container")).toBeVisible();
  }

  /** Sélectionne un statut d'homologation (par libellé) et enregistre (CMP-01). */
  async setHomologationStatus(optionLabel: string): Promise<void> {
    await this.openComplianceEdit(ApplicationPage.HOMOLOGATION_LABEL);
    await this.byTestId("compliance-homologation-status").selectOption({
      label: optionLabel,
    });
    await this.byTestId("compliance-submit-btn").click();
    await this.expectToaster(/Conformité mise à jour avec succès/i);
  }

  /** Le résumé de la ligne homologation affiche le statut attendu (CMP-01). */
  async expectHomologationPreview(text: string | RegExp): Promise<void> {
    await expect(
      this.complianceRow(ApplicationPage.HOMOLOGATION_LABEL),
    ).toContainText(text);
  }

  /** Le résumé de la ligne éco-conception affiche le grade attendu (CMP-04). */
  async expectEcoIndexGrade(grade: string): Promise<void> {
    await expect(
      this.complianceRow(ApplicationPage.ECO_INDEX_LABEL),
    ).toContainText(new RegExp(`Score:\\s*${grade}\\b`));
  }

  /** Le résumé de la ligne éco-conception indique l'absence de score (CMP-03). */
  async expectEcoIndexNotCalculated(): Promise<void> {
    await expect(
      this.complianceRow(ApplicationPage.ECO_INDEX_LABEL),
    ).toContainText(/Non calculé/i);
  }

  /** Modifie l'URL cible éco-index et enregistre (déclenche le reset côté serveur, CMP-03). */
  async changeEcoIndexUrlAndSave(url: string): Promise<void> {
    await this.openComplianceEdit(ApplicationPage.ECO_INDEX_LABEL);
    await this.byTestId("ecoindex-target-url-input").fill(url);
    await this.byTestId("compliance-submit-btn").click();
    await this.expectToaster(/Conformité mise à jour avec succès/i);
  }

  /** Le bouton « Calculer » l'éco-index est actif (droit d'écriture conformité, CMP-02). */
  async expectEcoIndexScanEnabled(): Promise<void> {
    await expect(
      this.complianceRow(ApplicationPage.ECO_INDEX_LABEL).getByTestId(
        "compliance-scan-ecoindex-btn",
      ),
    ).toBeEnabled();
  }

  /** Le bouton « Calculer » l'éco-index est désactivé (Lecteur sans droit, CMP-02). */
  async expectEcoIndexScanDisabled(): Promise<void> {
    await expect(
      this.complianceRow(ApplicationPage.ECO_INDEX_LABEL).getByTestId(
        "compliance-scan-ecoindex-btn",
      ),
    ).toBeDisabled();
  }

  // --- Durées DIMA / PDMA : valeurs autorisées (#1901, CMP-05/06) ---
  /**
   * Ouvre l'édition d'un axe (par son libellé de ligne, p. ex. « DIMA ») et vérifie que la liste
   * déroulante de durée propose exactement les valeurs autorisées (en heures), dans l'ordre attendu.
   */
  async expectComplianceDurationOptions(
    rowLabel: string,
    durationTestId: string,
    expectedHours: number[],
  ): Promise<void> {
    await this.openComplianceEdit(rowLabel);
    const values = await this.byTestId(durationTestId)
      .locator("option")
      .evaluateAll((els) =>
        els
          .map((el) => (el as HTMLOptionElement).value)
          .filter((value) => value !== ""),
      );
    expect(values).toEqual(expectedHours.map(String));
  }

  // --- Onglet Acteurs : ajout & import MAIA (#1825, MAI-*) ---
  /** Ouvre le formulaire d'ajout d'acteur depuis l'onglet Acteurs. */
  async openAddActorForm(): Promise<void> {
    await this.openTab("tab-actors");
    await this.byTestId("actor-add-btn").click();
    // Le data-testid parent (`actor-form-container`) écrase `actor-form` sur le <form> (fallthrough Vue).
    await expect(this.byTestId("actor-form-container")).toBeVisible();
  }

  /** Saisit un email et importe les informations de l'acteur depuis MAIA (MAI-02). */
  async importActorFromMaia(email: string): Promise<void> {
    await this.byTestId("actor-email-input").fill(email);
    await this.byTestId("admin-user-sync-maia-btn").click();
    await this.expectToaster(/Organisation synchronisée depuis MAIA/i);
  }

  /** Le prénom de l'acteur a été renseigné (par l'import MAIA) — MAI-02. */
  async expectActorFirstnameFilled(): Promise<void> {
    await expect(this.byTestId("actor-firstname-input")).not.toHaveValue("");
  }

  /** Le champ email est positionné AVANT le champ organisation dans le formulaire (MAI-03). */
  async expectActorEmailBeforeOrganization(): Promise<void> {
    const emailBox = await this.byTestId("actor-email-input").boundingBox();
    const orgBox = await this.byTestId("actor-organization").boundingBox();
    expect(emailBox).not.toBeNull();
    expect(orgBox).not.toBeNull();
    expect(emailBox!.y).toBeLessThan(orgBox!.y);
  }

  // --- CRU: Actors CRUD (CRU-01 to CRU-04) ---

  /**
   * Édite l'acteur dont la ligne contient `match` — jamais « le premier » : l'ordre
   * des lignes n'est pas déterministe (le endpoint acteurs ne trie pas sans `sortBy`),
   * et en exécution parallèle la première ligne peut être un acteur créé par un autre
   * test SANS organisation — le formulaire exige une organisation, son bouton
   * Enregistrer resterait désactivé (échec de campagne du 26/08 sur CRU-01).
   */
  async editActorByName(
    match: string,
    firstname: string,
    lastname: string,
  ): Promise<void> {
    await this.actorTable()
      .locator("tbody tr", { hasText: match })
      .first()
      .getByTestId("actor-edit-btn")
      .click();
    await expect(this.byTestId("actor-form-container")).toBeVisible();
    await this.byTestId("actor-firstname-input").fill(firstname);
    await this.byTestId("actor-lastname-input").fill(lastname);
    await this.confirmActorEdit(
      this.byTestId("actor-submit-btn"),
      firstname,
      lastname,
    );
    await this.expectToaster(/sauvegardé avec succès|enregistré/i);
  }

  async expectActorRowContains(text: string): Promise<void> {
    await expect(
      this.actorTable().locator("tr", { hasText: text }).first(),
    ).toBeVisible();
  }

  async expectActorSelectionKeyboard(actorIds: string[]): Promise<void> {
    const remove = this.byTestId("actor-bulk-delete-btn");
    const boxes = actorIds.map((id) => this.byTestId(`actor-row-select-${id}`));
    await expect(remove).toHaveCount(0);
    for (const box of boxes) {
      await box.press("Space");
      await expect(box).toBeFocused();
      await expect(remove).toBeEnabled();
    }
    await remove.press("Enter");
    const modal = this.byTestId("actor-delete-modal");
    await modal.getByTestId("delete-cancel-btn").press("Enter");
    await expect(modal).toBeHidden();
    // Le DSFR rend le focus au bouton après la fermeture de la modale.
    await expect(remove).toBeFocused();
    for (const box of boxes) {
      await expect(box).toBeChecked();
      await box.press("Space");
      await expect(box).toBeFocused();
    }
    await expect(remove).toHaveCount(0);
  }

  /**
   * Supprime par sélection multiple les acteurs dont les lignes contiennent `matches` —
   * jamais « les N premières lignes » : l'ordre n'est pas déterministe, et en parallèle
   * les premières lignes peuvent être des acteurs du seed ou d'autres tests, que la
   * suppression casserait.
   */
  async bulkDeleteActors(matches: string[]): Promise<void> {
    const remove = this.byTestId("actor-bulk-delete-btn");
    await expect(remove).toHaveCount(0);
    for (const match of matches) {
      await this.actorTable()
        .locator("tbody tr", { hasText: match })
        .first()
        .locator("input[type=checkbox]")
        .check();
      await expect(remove).toBeEnabled();
    }
    await remove.click();
    await expect(async () => {
      await expect(this.byTestId("actor-delete-modal")).toBeVisible();
      await this.byTestId("actor-delete-modal")
        .getByRole("button", { name: /supprimer|confirmer/i })
        .click();
    }).toPass({ timeout: 5000 });
    await this.expectToaster(/supprimé|succès/i);
    await expect(remove).toHaveCount(0);
  }

  async addGroupActor(actorType: string, organization: string): Promise<void> {
    await this.byTestId("actor-add-btn").click();
    await expect(this.byTestId("actor-form-container")).toBeVisible();
    // Ciblage par `name` : `DsfrCheckbox` écrase le `data-testid` reçu par le sien
    // (`input-checkbox-{id}`), donc `actor-is-group-checkbox` n'existe dans aucun élément. Et le
    // libellé ne dit plus « groupe » mais « Cet acteur est rattaché(e) à une entité ».
    await this.checkDsfrCheckbox(
      this.byTestId("actor-form-container").locator(
        'input[type=checkbox][name="isGroup"]',
      ),
    );
    await this.byTestId("actor-type-select").selectOption({
      label: actorType,
    });
    await this.selectOrganization("actor-organization", organization);
    await this.byTestId("actor-submit-btn").click();
    await this.expectToaster(/sauvegardé avec succès|enregistré/i);
  }

  async expectActorsReadOnly(): Promise<void> {
    await expect(this.byTestId("actor-add-btn")).toBeDisabled();
    await expect(this.byTestId("actor-edit-btn").first()).toBeDisabled();
    await this.actorTable()
      .getByRole("checkbox", { name: /^Sélectionner / })
      .first()
      .check();
    await expect(this.byTestId("actor-bulk-delete-btn")).toHaveCount(0);
  }

  async expectActorEmptyState(): Promise<void> {
    await expect(this.byTestId("actor-empty-state")).toBeVisible();
  }

  // --- CRU: Informations générales (CRU-05 to CRU-07) ---

  async openInfoEdit(): Promise<void> {
    await this.byTestId("info-edit-btn").click();
    await expect(this.byTestId("info-edit-modal")).toBeVisible();
  }

  async editInfos({
    description,
    label,
    priority,
  }: {
    description: string;
    label?: string;
    priority?: string;
  }): Promise<void> {
    await this.openInfoEdit();
    if (label !== undefined)
      await this.byTestId("application-label").fill(label);
    await this.byTestId("application-description")
      .locator('[data-testid="markdown-textarea"]')
      .fill(description);
    if (priority !== undefined)
      await this.byTestId("application-priority-restart").selectOption(
        priority,
      );
    await this.byTestId("application-submit-btn").click();
    await this.expectToaster("Application mise à jour avec succès");
  }

  async expectTitle(label: string): Promise<void> {
    await expect(this.byTestId("application-title")).toContainText(label);
  }

  async expectDescription(description: string): Promise<void> {
    await expect(this.byTestId("info-description")).toContainText(description);
  }

  async expectPriority(priority: string): Promise<void> {
    await expect(this.byTestId("info-priority-badge")).toContainText(priority);
  }

  /** Le champ « Priorité de redémarrage » du formulaire est éditable (AppWritePriority) — PRM-11. */
  async expectPriorityFieldEditable(): Promise<void> {
    await expect(this.byTestId("application-priority-restart")).toBeEnabled();
  }

  /** Les autres champs de la fiche restent en lecture seule (sans AppWrite) — PRM-11. */
  async expectBaseFieldsReadonly(): Promise<void> {
    await expect(this.byTestId("application-label")).toBeDisabled();
  }

  async addPurpose(): Promise<void> {
    await this.byTestId("application-purpose-add").click();
  }

  async addPopulation(): Promise<void> {
    await this.byTestId("application-population-add").click();
  }

  async editAndSaveInfos(): Promise<void> {
    await this.openInfoEdit();
    await this.byTestId("application-submit-btn").click();
    await this.expectToaster(/succès|enregistré|mis à jour/i);
  }

  // --- CRU: Delete application (CRU-09) ---

  async deleteApplication(confirmLabel: string): Promise<void> {
    await this.byTestId("application-delete-btn").click();
    await expect(this.byTestId("application-delete-modal")).toBeVisible();
    await this.byTestId("application-delete-input").fill(confirmLabel);
    await this.byTestId("application-delete-modal")
      .getByRole("button", { name: /supprimer|confirmer/i })
      .click();
  }

  // --- CRU: Hosting CRUD (CRU-10) ---

  async addHosting(label: string): Promise<void> {
    await this.byTestId("info-add-hosting-btn").click();
    await expect(this.byTestId("hosting-modal")).toBeVisible();
    await this.byTestId("hosting-label-input").fill(label);
    const optionSearch = this.byTestId("hosting-option-search-input");
    await expect(optionSearch).toBeVisible();
    const firstOption = this.byTestId("hosting-options-list")
      .locator("option")
      .first();
    await expect(firstOption).toBeAttached();
    const optionText = await firstOption.textContent();
    await optionSearch.fill(optionText?.trim() ?? "");
    await expect(this.byTestId("hosting-submit-btn")).toBeEnabled();
    await this.byTestId("hosting-submit-btn").click();
    await this.expectToaster(/succès|enregistré|créé/i);
  }

  async editFirstHosting(newLabel: string): Promise<void> {
    await this.byTestId("hosting-edit-btn").first().click();
    await expect(this.byTestId("hosting-modal")).toBeVisible();
    await this.byTestId("hosting-label-input").fill(newLabel);
    await expect(this.byTestId("hosting-submit-btn")).toBeEnabled();
    await this.byTestId("hosting-submit-btn").click();
    await this.expectToaster(/succès|enregistré|mis à jour/i);
    await expect(this.byTestId("hosting-modal")).toBeHidden();
  }

  async deleteFirstHosting(): Promise<void> {
    await this.byTestId("hosting-delete-btn").first().click();
    await expect(this.byTestId("delete-confirm-btn")).toBeVisible();
    await this.byTestId("delete-confirm-btn").click();
    await this.expectToaster(/succès|supprimé/i);
  }

  // --- FIC-23 : onglet Technologies, fin de vie saisie à la main (#2454) ---

  private technologyTable = () =>
    this.byTestId("technology-table").filter({ visible: true }).first();

  private technologyRow = (product: string) =>
    this.technologyTable().locator("tbody tr").filter({ hasText: product });

  async expectTechnologiesTabLoaded(): Promise<void> {
    await expect(
      this.technologyTable()
        .or(this.byTestId("technology-empty-state"))
        .first(),
    ).toBeVisible();
  }

  async expectTechnologyCreationAllowed(allowed: boolean): Promise<void> {
    await this.expectTechnologiesTabLoaded();
    await expect(this.byTestId("technology-add-btn")).toBeEnabled({
      enabled: allowed,
    });
  }

  async editTechnologyProduct(
    product: string,
    newProduct: string,
  ): Promise<void> {
    await this.technologyRow(product)
      .getByTestId("technology-edit-btn")
      .click();
    await this.byTestId("technology-product-input").fill(newProduct);
  }

  async enterNewTechnology(
    technology: string,
    product: string,
    version: string,
  ): Promise<void> {
    await this.byTestId("technology-add-btn").click();
    await this.byTestId("technology-name-input").fill(technology);
    await this.byTestId("technology-product-input").fill(product);
    await this.byTestId("technology-version-input").fill(version);
  }

  async expectTechnologySaveError(message: string | RegExp): Promise<void> {
    const error = this.byTestId("technology-form-error");
    await expect(error).toBeVisible();
    await expect(error).toContainText(message);
    await expect(this.byTestId("app-toaster")).not.toContainText(
      "Technologie sauvegardée avec succès",
    );
  }

  async expectTechnologyDraft(
    technology: string,
    product: string,
    version: string,
  ): Promise<void> {
    await expect(this.byTestId("technology-name-input")).toHaveValue(
      technology,
    );
    await expect(this.byTestId("technology-product-input")).toHaveValue(
      product,
    );
    await expect(this.byTestId("technology-version-input")).toHaveValue(
      version,
    );
  }

  async correctTechnology(technology: string, version: string): Promise<void> {
    await this.byTestId("technology-name-input").fill(technology);
    await this.byTestId("technology-version-input").fill(version);
  }

  async expectTechnologySaved(): Promise<void> {
    await expect(this.byTestId("technology-form-container")).toBeHidden();
    await this.expectToaster("Technologie sauvegardée avec succès");
  }

  async submitTechnology(method: "POST" | "PATCH") {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        (r) =>
          /\/applications\/[^/]+\/technologies(?:\/[^/]+)?$/.test(
            new URL(r.url()).pathname,
          ) && r.request().method() === method,
      ),
      this.byTestId("technology-submit-btn").click(),
    ]);
    return {
      status: response.status(),
      body: (await response.json()) as unknown,
    };
  }

  /**
   * Ajoute une technologie dont le produit est inconnu d'endoflife.date, avec une fin de vie
   * saisie à la main. Le champ de saisie n'est proposé que lorsque l'automatique ne peut pas
   * répondre (produit hors catalogue, ou catalogue indisponible) : son apparition fait partie
   * de ce qui est vérifié.
   */
  async addTechnologyWithManualEol(
    technology: string,
    product: string,
    version: string,
    eolDate: string,
  ): Promise<void> {
    await this.byTestId("technology-add-btn").click();
    // Le data-testid parent (`technology-form-container`) écrase `technology-form` sur le
    // <form> (fallthrough Vue), comme pour le formulaire acteur.
    await expect(this.byTestId("technology-form-container")).toBeVisible();
    await this.byTestId("technology-name-input").fill(technology);
    await this.byTestId("technology-product-input").fill(product);
    await this.byTestId("technology-version-input").fill(version);
    const manualEol = this.byTestId("technology-manual-eol-input");
    await expect(manualEol).toBeVisible();
    await manualEol.fill(eolDate);
    await expect(this.byTestId("technology-submit-btn")).toBeEnabled();
    await this.byTestId("technology-submit-btn").click();
    await this.expectToaster(/succès|sauvegard/i);
    await expect(this.byTestId("technology-form-container")).toBeHidden();
  }

  /**
   * La ligne du produit porte le badge de statut attendu ET la mention « saisie manuelle »,
   * sans aucun des états d'erreur d'endoflife.date (« Produit non suivi », « Non vérifiée »,
   * « Version non reconnue ») — une ligne manuelle a pourtant, en base, la même signature
   * qu'un produit non suivi.
   */
  async expectTechnologyManualEol(
    product: string,
    badgeLabel: string | RegExp,
  ): Promise<void> {
    const row = this.technologyRow(product);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(badgeLabel);
    const mention = row.locator('[data-testid^="technology-eol-manual-"]');
    await expect(mention).toBeVisible();
    await expect(mention).toContainText("saisie manuelle");
    await expect(mention).toHaveAttribute("title", /renseignée à la main/);
    for (const state of ["unknown", "unchecked", "unrecognized"]) {
      await expect(
        row.locator(`[data-testid^="technology-eol-${state}-"]`),
      ).toHaveCount(0);
    }
  }

  async deleteTechnology(product: string): Promise<void> {
    await this.technologyRow(product)
      .getByTestId("technology-delete-btn")
      .click();
    await expect(this.byTestId("delete-confirm-btn")).toBeVisible();
    await this.byTestId("delete-confirm-btn").click();
    await this.expectToaster(/succès|supprimé/i);
    await expect(this.technologyRow(product)).toHaveCount(0);
  }

  // --- CRU: Label / nom alternatif CRUD (CRU-11) ---

  async addLabel(value: string): Promise<void> {
    await this.byTestId("info-add-label-btn").click();
    await expect(this.byTestId("label-modal")).toBeVisible();
    await this.byTestId("label-value-input").fill(value);
    await this.byTestId("label-submit-btn").click();
    await this.expectToaster(/succès|enregistré|créé/i);
  }

  async editFirstLabel(newValue: string): Promise<void> {
    await this.byTestId("label-edit-btn").first().click();
    await expect(this.byTestId("label-modal")).toBeVisible();
    await this.byTestId("label-value-input").fill(newValue);
    await this.byTestId("label-submit-btn").click();
    await this.expectToaster(/succès|enregistré|mis à jour/i);
  }

  async deleteFirstLabel(): Promise<void> {
    await this.byTestId("label-delete-btn").first().click();
    await expect(this.byTestId("delete-confirm-btn")).toBeVisible();
    await this.byTestId("delete-confirm-btn").click();
    await this.expectToaster(/succès|supprimé/i);
  }

  // --- CRU: Statuses CRUD (CRU-12) ---

  async addStatus(statusValue: string): Promise<void> {
    await this.byTestId("add-status-btn").click();
    await expect(this.byTestId("status-form-modal")).toBeVisible();
    await this.byTestId("status-select").selectOption(statusValue);
    await this.byTestId("status-submit-btn").click();
    await this.expectToaster(/succès|enregistré|créé/i);
  }

  async editFirstStatus(newStatusValue: string): Promise<void> {
    await this.byTestId("status-edit-btn").first().click();
    await expect(this.byTestId("status-form-modal")).toBeVisible();
    await this.byTestId("status-select").selectOption(newStatusValue);
    await this.byTestId("status-submit-btn").click();
    await this.expectToaster(/succès|enregistré|mis à jour/i);
  }

  async deleteFirstStatus(): Promise<void> {
    await this.byTestId("status-delete-btn").first().click();
    await expect(this.byTestId("delete-status-modal")).toBeVisible();
    await this.byTestId("delete-status-modal")
      .getByRole("button", { name: /supprimer/i })
      .click();
    await this.expectToaster(/succès|supprimé/i);
  }

  async expectStatusesTableContains(text: string): Promise<void> {
    await expect(
      this.byTestId("statuses-table").locator("tr", { hasText: text }).first(),
    ).toBeVisible();
  }

  // --- CRU: Relations CRUD (CRU-13) ---

  private addRelationBtn(): Locator {
    return this.page.getByRole("button", {
      name: /Ajouter une relation/i,
    });
  }

  async addRelation(targetLabel: string): Promise<void> {
    const btn = this.addRelationBtn();
    await expect(btn).toBeEnabled();
    await btn.click();
    const input = this.page
      .locator('[data-testid="relation-suggestions-input"] input')
      .first();
    await expect(input).toBeVisible({ timeout: 10000 });
    await input.fill(targetLabel);
    const suggestionsList = this.page
      .locator('[data-testid="suggestions-list"]')
      .first();
    await expect(suggestionsList).toBeVisible({ timeout: 10000 });
    // Sélectionne la suggestion correspondant EXACTEMENT à la cible (pas la 1ʳᵉ, non déterministe) ;
    // le filtre par texte laisse Playwright auto-attendre la stabilisation de la liste débouncée.
    await suggestionsList
      .locator(".suggestion-item", { hasText: targetLabel })
      .first()
      .click();
    const saveBtn = this.page
      .getByRole("button", { name: /Enregistrer/i })
      .first();
    await expect(saveBtn).toBeVisible({ timeout: 5000 });
    await saveBtn.click();
    await this.expectToaster(/succès|enregistré|créé/i);
  }

  private relationRow(id: string): Locator {
    return this.byTestId("relations-table")
      .locator("tbody tr")
      .filter({ has: this.byTestId(`relation-row-select-${id}`) });
  }

  async editRelationType(id: string, typeLabel: string): Promise<void> {
    await this.selectRelationsList();
    const row = this.relationRow(id);
    await row.getByTestId("relation-edit-btn").click();
    const modal = this.byTestId("relation-edit-modal");
    await modal
      .getByRole("combobox", { name: "Type de relation" })
      .selectOption({ label: typeLabel });
    await modal.getByTestId("edit-relation-save-btn").click();
    await this.expectToaster(/relation mise à jour/i);
    await expect(row).toContainText(typeLabel);
  }

  async deleteRelationById(id: string): Promise<void> {
    await this.selectRelationsList();
    const row = this.relationRow(id);
    await row.getByRole("checkbox").check();
    await expect(
      this.byTestId("relations-table").getByRole("checkbox", { checked: true }),
    ).toHaveCount(1);
    await this.byTestId("relation-delete-selected-btn").click();
    const modal = this.byTestId("relation-delete-modal");
    await modal.getByTestId("delete-confirm-btn").click();
    await this.expectToaster(/relations supprimées/i);
    await expect(modal).toBeHidden();
    await expect(row).toHaveCount(0);
  }

  async expectRelationsTableContains(text: string): Promise<void> {
    await this.selectRelationsList();
    await expect(
      this.byTestId("relations-table").locator("tr", { hasText: text }).first(),
    ).toBeVisible();
  }

  async expectRelationsEmpty(): Promise<void> {
    await this.selectRelationsList();
    await expect(this.byTestId("relations-empty")).toBeVisible();
  }

  // --- CRU: Links CRUD (CRU-14) ---

  async addLink(url: string, description: string): Promise<void> {
    await this.byTestId("link-add-btn").click();
    await expect(this.byTestId("link-modal")).toBeVisible();
    await this.byTestId("link-type-select").selectOption("documentation");
    await this.byTestId("link-url-input").fill(url);
    await this.byTestId("link-description-input").fill(description);
    await this.byTestId("link-submit-btn").click();
    await this.expectToaster(/succès|enregistré|créé/i);
  }

  async editFirstLink(newUrl: string): Promise<void> {
    await this.byTestId("link-edit-btn").first().click();
    await expect(this.byTestId("link-modal")).toBeVisible();
    await this.byTestId("link-url-input").fill(newUrl);
    await this.byTestId("link-submit-btn").click();
    await this.expectToaster(/succès|enregistré|mis à jour/i);
  }

  async deleteFirstLink(): Promise<void> {
    await this.byTestId("link-delete-btn").first().click();
    await expect(this.byTestId("delete-confirm-btn")).toBeVisible();
    await this.byTestId("delete-confirm-btn").click();
    await this.expectToaster(/succès|supprimé/i);
  }

  async expectLinkItemContains(text: string): Promise<void> {
    await expect(this.byTestId("link-item").first()).toContainText(text);
  }

  // --- CRU: RGAA CRUD (CRU-15) ---

  async addRgaaDeclaration(serviceUrl: string, score: string): Promise<void> {
    await this.byTestId("rgaa-add-btn").click();
    await this.byTestId("rgaa-form-service-url").fill(serviceUrl);
    await this.byTestId("rgaa-form-score").fill(score);
    await this.byTestId("rgaa-form-submit").click();
    await this.expectToaster(/succès|enregistré|créé/i);
  }

  async editFirstRgaa(newScore: string): Promise<void> {
    await this.byTestId("rgaa-edit-btn").first().click();
    await this.byTestId("rgaa-form-score").fill(newScore);
    await this.byTestId("rgaa-form-submit").click();
    await this.expectToaster(/succès|enregistré|mis à jour/i);
  }

  async deleteFirstRgaa(): Promise<void> {
    this.page.once("dialog", (dialog) => dialog.accept());
    await this.byTestId("rgaa-delete-btn").first().click();
    await this.expectToaster(/supprimé/i);
  }

  async expectRgaaTableContains(text: string): Promise<void> {
    await expect(
      this.byTestId("rgaa-table").locator("tr", { hasText: text }).first(),
    ).toBeVisible();
  }

  async expectRgaaEmpty(): Promise<void> {
    await expect(this.byTestId("rgaa-empty")).toBeVisible();
  }

  // --- Catalogue de données applicatives : rattachement / création / édition / détachement
  // depuis l'onglet Données (DAT-07 à DAT-10, feature CRUD catalogue de données) ---

  /** Ligne portant les boutons « Modifier »/« Détacher » de `dataApplicationId`. */
  private dataRow(dataApplicationId: string): Locator {
    return this.byTestId(`data-application-edit-btn-${dataApplicationId}`)
      .locator("..")
      .locator("..");
  }

  /** Ouvre le modal de rattachement/création d'une donnée (DAT-07, DAT-08). */
  async openAddDataModal(): Promise<void> {
    await this.byTestId("data-application-add-btn").click();
    await expect(this.byTestId("data-application-modal")).toBeVisible();
  }

  /**
   * Recherche une donnée existante du catalogue par un terme (≥ 3 caractères, recherche serveur
   * débouncée 300 ms) puis sélectionne l'option correspondant à `descriptionId` dans la datalist.
   * Un `<option>` de `<datalist>` natif n'est jamais « visible » pour Playwright : on attend
   * `state: "attached"`. Le texte injecté dans le champ est celui réellement rendu par l'option
   * (nom + famille éventuelle entre parenthèses), jamais reconstruit côté test — DAT-07.
   */
  async searchAndSelectExistingData(
    searchTerm: string,
    descriptionId: string,
  ): Promise<void> {
    const input = this.byTestId("data-description-search-input");
    await input.fill(searchTerm);
    const option = this.byTestId(`data-description-option-${descriptionId}`);
    await option.waitFor({ state: "attached" });
    const optionText = (await option.textContent())?.trim() ?? "";
    await input.fill(optionText);
  }

  /** Bascule le modal en mode « création d'une nouvelle donnée de catalogue » (DAT-08). */
  async switchToCreateNewDescription(): Promise<void> {
    await this.byTestId("data-application-create-description-toggle").click();
  }

  /** Renseigne le nom de la nouvelle donnée de catalogue (DAT-08). */
  async fillNewDescriptionName(name: string): Promise<void> {
    await this.byTestId("new-description-name-input").fill(name);
  }

  /**
   * Crée une nouvelle famille métier inline (bouton « + Créer une nouvelle famille » puis « Ajouter »)
   * et l'ajoute au panier de familles de la donnée en cours de création/édition — DAT-08, DAT-13.
   */
  async createNewFamilyInline(path: string): Promise<void> {
    await this.byTestId("new-description-create-family-toggle").click();
    await this.byTestId("new-family-path-input").fill(path);
    await this.byTestId("new-family-add-btn").click();
    // Le POST est asynchrone. La fermeture du formulaire reprend le focus
    // et fermerait les suggestions d'un autre champ déjà en cours de saisie.
    await expect(this.familyChip(path)).toBeVisible();
    await expect(
      this.byTestId("new-description-create-family-toggle"),
    ).toBeFocused();
  }

  private familyChip(path: string): Locator {
    return this.byTestId("new-description-families").getByRole("button", {
      name: `Retirer la famille : ${path}`,
      exact: true,
    });
  }

  /**
   * Ajoute une famille métier EXISTANTE au panier de familles via le picker `AccessibleAutocomplete`
   * (recherche par chemin, sélection par option accessible) — DAT-13, DAT-14.
   */
  async addExistingFamily(familyPath: string): Promise<void> {
    const picker = this.byTestId("new-description-family-search");
    await picker.getByRole("combobox").fill(familyPath);
    const option = picker.getByRole("option", {
      name: familyPath,
      exact: true,
    });
    await expect(option).toBeVisible();
    await option.click();
    await expect(this.familyChip(familyPath)).toBeVisible();
  }

  /** Retire une famille du panier en cliquant son chip (identique en création et en édition) — DAT-14. */
  async removeFamilyChip(familyPath: string): Promise<void> {
    const chip = this.familyChip(familyPath);
    await chip.click();
    await expect(chip).toHaveCount(0);
  }

  /**
   * Ajoute une application source au panier via le picker `AccessibleAutocomplete` (recherche par
   * libellé, sélection par option accessible) — DAT-15, DAT-16.
   */
  async addApplicationSource(label: string): Promise<void> {
    const picker = this.byTestId("new-description-application-source-search");
    await picker.getByRole("combobox").fill(label);
    const option = picker.getByRole("option", { name: label, exact: true });
    await expect(option).toBeVisible();
    await option.click();
    await expect(
      this.byTestId("new-description-applications-source").getByRole("button", {
        name: `Retirer l'application source : ${label}`,
        exact: true,
      }),
    ).toBeVisible();
  }

  /**
   * Ajoute un tag à la nouvelle donnée via le picker `AccessibleAutocomplete` : les suggestions
   * n'ont pas de `data-testid` par item mais sont exposées en `role="option"` (nom du tag = nom
   * accessible) — DAT-08.
   */
  async addNewDescriptionTag(tagName: string): Promise<void> {
    const picker = this.byTestId("new-description-tag-search");
    await picker
      .getByRole("combobox", { name: "Rechercher un tag à ajouter" })
      .fill(tagName);
    const option = picker.getByRole("option", { name: tagName, exact: true });
    await expect(option).toBeVisible();
    await option.click();
    await expect(
      this.byTestId("new-description-tags").getByRole("button", {
        name: `Retirer le tag : ${tagName}`,
        exact: true,
      }),
    ).toBeVisible();
  }

  /**
   * Soumet le modal de rattachement/création (POST) et renvoie l'identifiant de la ligne
   * `DataApplication` créée, capturé depuis la réponse réseau, pour permettre un nettoyage précis
   * en `finally` (DAT-07, DAT-08).
   */
  async submitNewDataAttachment(): Promise<string> {
    const [response] = await Promise.all([
      this.page.waitForResponse(
        (r) =>
          /\/data-catalog\/applications\/[^/]+$/.test(r.url()) &&
          r.request().method() === "POST",
      ),
      this.byTestId("data-application-submit-btn").click(),
    ]);
    await this.expectToaster(/succès/i);
    expect(response.ok()).toBe(true);
    const body = (await response.json()) as { id: string };
    expect(body.id).toMatch(/\S/);
    return body.id;
  }

  async expectDataRowTag(
    dataApplicationId: string,
    name: string,
  ): Promise<void> {
    const tag = this.dataRow(dataApplicationId).getByTestId(
      "data-application-tag-link",
    );
    await expect(tag).toBeVisible();
    await expect(tag).toHaveText(name);
  }

  /** Ouvre le modal d'édition d'une donnée déjà rattachée, depuis sa ligne (DAT-09). */
  async openEditDataModal(dataApplicationId: string): Promise<void> {
    await this.byTestId(
      `data-application-edit-btn-${dataApplicationId}`,
    ).click();
    await expect(this.byTestId("data-application-modal")).toBeVisible();
  }

  /** En édition, le champ de recherche de donnée est verrouillé (la donnée liée ne se remplace pas) — DAT-09. */
  async expectDataSearchLocked(): Promise<void> {
    await expect(this.byTestId("data-description-search-input")).toBeDisabled();
  }

  /** Valeur actuellement sélectionnée du select sensibilité, modal d'édition déjà ouvert (DAT-09). */
  currentSensibilityValue(): Promise<string> {
    return this.byTestId("data-application-sensibility-select").inputValue();
  }

  /**
   * Sélectionne, dans le modal d'édition déjà ouvert, une sensibilité DIFFÉRENTE de `excludeValue`
   * et renvoie `{ value, label }` ou `null` si le référentiel n'expose aucune alternative — DAT-09.
   */
  async selectDifferentSensibility(
    excludeValue: string,
  ): Promise<{ value: string; label: string } | null> {
    const select = this.byTestId("data-application-sensibility-select");
    const options = await select.locator("option:enabled").evaluateAll(
      (els, exclude) =>
        els
          .map((el) => ({
            value: (el as HTMLOptionElement).value,
            label: (el.textContent ?? "").trim(),
          }))
          .filter((o) => o.value !== "" && o.value !== exclude),
      excludeValue,
    );
    if (!options.length) return null;
    const [chosen] = options;
    await select.selectOption(chosen.value);
    await expect(select).toHaveValue(chosen.value);
    return chosen;
  }

  /** Soumet le modal d'édition (formulaire déjà rempli) — DAT-09. */
  async submitDataEdit(): Promise<void> {
    await this.byTestId("data-application-submit-btn").click();
    await this.expectToaster(/succès/i);
  }

  /** La ligne de la donnée `dataApplicationId` affiche le libellé de sensibilité attendu (DAT-09). */
  async expectDataRowSensibility(
    dataApplicationId: string,
    label: string,
  ): Promise<void> {
    await expect(this.dataRow(dataApplicationId)).toContainText(label);
  }

  /** Détache une donnée depuis sa ligne dans l'onglet Données (DAT-10). */
  async deleteDataRow(dataApplicationId: string): Promise<void> {
    await this.byTestId(
      `data-application-delete-btn-${dataApplicationId}`,
    ).click();
    await expect(this.byTestId("delete-confirmation-modal")).toBeVisible();
    await this.byTestId("delete-confirm-btn").click();
    await this.expectToaster(/succès/i);
  }

  /** La ligne de la donnée `dataApplicationId` n'est plus présente dans le tableau (DAT-10). */
  async expectDataRowAbsent(dataApplicationId: string): Promise<void> {
    await expect(
      this.byTestId(`data-application-delete-btn-${dataApplicationId}`),
    ).toHaveCount(0);
  }

  /** Une ligne du tableau Données contient `text` (ex. le nom) — DAT-07, DAT-08. */
  async expectDataRowContains(text: string): Promise<void> {
    await expect(
      this.byTestId("data-application-table")
        .locator("tbody tr", { hasText: text })
        .first(),
    ).toBeVisible();
  }

  /** La ligne portant `rowText` (ex. le nom) contient aussi tous les `additionalTexts` (ex. les familles) — DAT-08, DAT-13. */
  async expectDataRowContainsAll(
    rowText: string,
    additionalTexts: string[],
  ): Promise<void> {
    const row = this.byTestId("data-application-table")
      .locator("tbody tr", { hasText: rowText })
      .first();
    await expect(row).toBeVisible();
    for (const text of additionalTexts) {
      await expect(row).toContainText(text);
    }
  }

  /** La ligne `dataApplicationId` contient `text` (ex. une famille ajoutée) — DAT-14. */
  async expectDataRowByIdContains(
    dataApplicationId: string,
    text: string,
  ): Promise<void> {
    await expect(this.dataRow(dataApplicationId)).toContainText(text);
  }

  /** La ligne `dataApplicationId` NE contient PAS `text` (ex. une famille retirée) — DAT-14. */
  async expectDataRowNotContains(
    dataApplicationId: string,
    text: string,
  ): Promise<void> {
    await expect(this.dataRow(dataApplicationId)).not.toContainText(text);
  }

  /**
   * Clique le chip cliquable « application source » (libellé `label`) de la ligne
   * `dataApplicationId`, qui redirige vers la fiche de cette application source — DAT-15.
   */
  async clickApplicationSourceTag(
    dataApplicationId: string,
    label: string,
  ): Promise<void> {
    await this.dataRow(dataApplicationId)
      .locator(".application-source-tag", { hasText: label })
      .click();
  }

  /** La navigation a redirigé vers la fiche de l'application `applicationId` — DAT-15, DAT-16. */
  async expectOnApplicationProfile(
    applicationId: string,
    label: string,
  ): Promise<void> {
    // Le détail de la donnée commence par la même URL que la fiche.
    await expect(this.page).toHaveURL(
      (url) => url.pathname === `/applications/${applicationId}`,
    );
    await expect(this.root()).toBeVisible();
    await expect(this.byTestId("application-title")).toHaveText(label);
  }

  // --- Bloc « Date de création / Dernière modification de la fiche » (#2415) ---

  /**
   * Le bloc n'est rendu que si l'utilisateur a METADATA_READ SUR CETTE FICHE. Son absence
   * est donc un état légitime, pas un échec de chargement : on assert sur le compte.
   */
  async expectFicheMetadataVisible(): Promise<void> {
    await expect(this.byTestId("application-metadata-highlight")).toBeVisible();
  }

  async expectLastModificationAuthor(author: string): Promise<void> {
    const updated = this.byTestId("application-metadata-highlight").getByTestId(
      "application-updated-at",
    );
    await expect(updated).toContainText(`(${author})`);
  }

  async expectFicheMetadataAbsent(): Promise<void> {
    await expect(this.byTestId("application-metadata-highlight")).toHaveCount(
      0,
    );
  }

  /** Texte de la ligne « Date de création de la fiche » (date + auteur). */
  async ficheCreatedAtText(): Promise<string> {
    return (await this.byTestId("application-created-at").innerText()).trim();
  }
}
