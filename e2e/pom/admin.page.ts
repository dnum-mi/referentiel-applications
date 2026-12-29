import { expect, type Locator } from "@playwright/test";
import { expectReachableByTab } from "../support/accessibility";
import { BasePage } from "./base.page";

/** Page Object — Administration & matrice de permissions (`/administration`). */
export class AdminPage extends BasePage {
  private editingUserEmail = "";

  private async confirmPersonalEdit(
    button: Locator,
    message: string,
    values: string[] = [],
  ): Promise<void> {
    const confirmation = this.page
      .waitForEvent("dialog")
      .then(async (dialog) => {
        try {
          expect(dialog.type()).toBe("confirm");
          expect(dialog.message()).toContain(message);
          for (const value of values) expect(dialog.message()).toContain(value);
        } catch (error) {
          await dialog.dismiss();
          throw error;
        }
        await dialog.accept();
      });
    await Promise.all([confirmation, button.click()]);
  }

  private adminTabs = () => this.byTestId("admin-tabs");
  private selectedTab = () =>
    this.adminTabs().getByRole("tab", { selected: true });
  private usersTable = () => this.byTestId("admin-users-table");
  private permsTable = () => this.byTestId("role-matrix-table");
  private permsSave = () => this.byTestId("role-matrix-save");
  private userSearch = () => this.byTestId("admin-user-search");

  async open(): Promise<void> {
    await this.goto("/administration");
    await expect(this.adminTabs()).toBeVisible();
  }

  /** Tente d'aller sur la page admin sans présumer de l'accès (cas non-admin). */
  async goToAdministration(): Promise<void> {
    await this.goto("/administration");
  }

  async expectLoaded(): Promise<void> {
    await expect(this.adminTabs()).toBeVisible();
    await expect(this.usersTable()).toBeVisible();
  }

  /** L'URL peut être conservée pour la reconnexion, mais aucun contenu admin n'est monté. */
  async expectNotLoaded(): Promise<void> {
    await expect(this.adminTabs()).toHaveCount(0);
    await expect(this.usersTable()).toHaveCount(0);
  }

  // --- Tuiles thématiques (#2419) : chaque thème donne accès à un sous-ensemble d'onglets. ---

  private themeTile = (id: string) => this.byTestId(`admin-theme-tile-${id}`);

  /** Sélectionne le thème `id` (idempotent : sans effet néfaste si déjà actif). */
  async switchToTheme(id: string): Promise<void> {
    await this.themeTile(id).click();
  }

  /** #2446 — Un thème dont aucun onglet n'est accessible n'est pas proposé du tout. */
  async expectThemeTileAbsent(id: string): Promise<void> {
    await expect(this.themeTile(id)).toHaveCount(0);
  }

  async expectThemeTileVisible(id: string): Promise<void> {
    await expect(this.themeTile(id)).toBeVisible();
  }

  async openDiagnosticLink(): Promise<void> {
    await this.goto("/administration?tab=tab-permission-diagnostic");
    await expect(this.adminTabs()).toBeVisible();
  }

  async expectDiagnosticSelected(): Promise<void> {
    await expect(this.themeTile("rights")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await this.expectSelectedTab("Diagnostic des droits");
    await expect(this.selectedTab()).toBeInViewport({ ratio: 0.99 });
    await expect(this.byTestId("permission-diagnostic")).toBeVisible();
  }

  async expectSelectedTab(name: string): Promise<void> {
    await expect(this.selectedTab()).toHaveAccessibleName(name);
  }

  async activateThemeByKeyboard(
    name: "Utilisateurs" | "Droits",
    tabs: string[],
  ): Promise<void> {
    const themes = this.byTestId("admin-theme-tiles");
    const button = themes.getByRole("button", { name, exact: true });
    await expectReachableByTab(this.page, button);
    await this.page.keyboard.press("Enter");
    await expect(
      themes.getByRole("button", { pressed: true }),
    ).toHaveAccessibleName(name);
    await expect(this.adminTabs().getByRole("tab")).toHaveText(tabs);
    await this.expectSelectedTab(tabs[0]);
    await expectReachableByTab(this.page, this.selectedTab());
    await this.page.keyboard.press("End");
    await this.expectSelectedTab(tabs[tabs.length - 1]);
    await expect(this.selectedTab()).toBeFocused();
  }

  /** Onglet visible dans la barre du thème actif. */
  async expectTabVisible(name: RegExp): Promise<void> {
    await expect(this.adminTabs().getByRole("tab", { name })).toBeVisible();
  }

  /** Onglet absent de la barre du thème actif (droits insuffisants). */
  async expectTabAbsent(name: RegExp): Promise<void> {
    await expect(this.adminTabs().getByRole("tab", { name })).toHaveCount(0);
  }

  // --- Revue datasteward (ADM-24..26) ---

  private correlationsTable = () => this.byTestId("admin-correlations-table");

  private async waitForCorrelationList(action: () => Promise<unknown>) {
    const response = this.page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname.endsWith("/correlation-suggestions") &&
        res.request().method() === "GET",
      { timeout: 60_000 },
    );
    await action();
    expect([200, 304]).toContain((await response).status());
    await expect(this.correlationsTable()).toBeVisible();
  }

  async openCorrelationsTab(): Promise<void> {
    // Le changement de thème ouvre immédiatement son premier onglet accessible.
    await this.waitForCorrelationList(async () => {
      await this.switchToTheme("campaigns");
      await this.adminTabs()
        .getByRole("tab", { name: "Revue datasteward", exact: true })
        .click();
    });
    await expect(this.byTestId("admin-correlations-title")).toBeVisible();
  }

  async filterCorrelations(
    status: "PENDING" | "ACCEPTED" | "REJECTED",
  ): Promise<void> {
    // DsfrSelect peut transmettre le testid à son wrapper : viser le libellé natif.
    const select = this.page.getByLabel("Filtrer par statut", { exact: true });
    if ((await select.inputValue()) === status) return;
    await this.waitForCorrelationList(() => select.selectOption(status));
    await expect(select).toHaveValue(status);
  }

  private async correlationRow(id: string) {
    const table = this.correlationsTable();
    const first = table.getByRole("button", { name: /^Première page/ });
    if (await first.isEnabled())
      await this.waitForCorrelationList(() => first.click());
    const row = table.locator("tbody tr").filter({
      has: this.byTestId(`correlation-source-link-${id}`),
    });
    // La détection porte sur tout le référentiel : la fixture n'est pas forcément
    // sur la première page. Identifier la paire par son id, jamais par sa position.
    for (let page = 0; page < 100; page += 1) {
      if (await row.count()) {
        await expect(row).toHaveCount(1);
        return row;
      }
      const next = table.getByRole("button", { name: /^Page suivante/ });
      if (!(await next.isEnabled())) break;
      await this.waitForCorrelationList(() => next.click());
    }
    throw new Error(`Suggestion de corrélation ${id} absente de la liste`);
  }

  async expectCorrelationSuggestion(
    id: string,
    sourceLabel: string,
    targetLabel: string,
    status: string,
  ): Promise<void> {
    const row = await this.correlationRow(id);
    await expect(row.getByTestId(`correlation-source-link-${id}`)).toHaveText(
      sourceLabel,
    );
    await expect(row.getByTestId(`correlation-target-link-${id}`)).toHaveText(
      targetLabel,
    );
    await expect(row).toContainText(status);
    await expect(row.getByTestId(`correlation-signals-${id}`)).toContainText(
      "1 donnée partagée",
    );
  }

  async reviewCorrelation(
    id: string,
    action: "accept" | "reject",
  ): Promise<void> {
    const row = await this.correlationRow(id);
    await row.getByTestId(`${action}-suggestion-${id}`).click();
    const modal = this.byTestId("correlation-confirm-modal");
    await expect(modal).toBeVisible();
    const response = this.page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname.endsWith(
          `/correlation-suggestions/${id}/${action}`,
        ) && res.request().method() === "POST",
    );
    await this.waitForCorrelationList(() =>
      modal.getByTestId("correlation-confirm-btn").click(),
    );
    expect((await response).status()).toBe(200);
    await this.expectToaster(
      action === "accept" ? /Suggestion acceptée/ : /Suggestion rejetée/,
    );
    await expect(this.byTestId(`correlation-source-link-${id}`)).toHaveCount(0);
  }

  async runCorrelationDetection(): Promise<void> {
    const response = this.page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname.endsWith("/correlation-suggestions/run") &&
        res.request().method() === "POST",
      { timeout: 60_000 },
    );
    await this.waitForCorrelationList(() =>
      this.byTestId("run-detection-button").click(),
    );
    expect((await response).status()).toBe(200);
    await this.expectToaster(/Détection terminée/);
    await expect(this.byTestId("run-detection-button")).toBeEnabled();
  }

  private editModal = () => this.byTestId("admin-edit-user-modal");

  async searchUser(value: string): Promise<void> {
    // `admin-user-search` est un <form> : on remplit l'<input> à l'intérieur.
    // On attend le refetch débouncé de la liste : sinon il peut survenir APRÈS l'ouverture du modal
    // d'édition et le démonter (la ligne porte le modal) — cf. #1830.
    const refetch = this.page
      .waitForResponse(
        (r) =>
          /\/users\?/.test(r.url()) &&
          r.url().includes("search") &&
          r.request().method() === "GET",
        { timeout: 10_000 },
      )
      .catch(() => null);
    await this.userSearch().locator("input").fill(value);
    await refetch;
  }

  /** Recherche un utilisateur et vérifie qu'il apparaît dans la table (PRM-03). */
  async expectUserRow(email: string): Promise<void> {
    await this.searchUser(email);
    await expect(this.usersTable()).toContainText(email);
  }

  /**
   * Cible la LIGNE dont la cellule Email vaut EXACTEMENT `email`.
   * Le matching par sous-chaîne (`hasText`) ne suffit pas : `admin@example.com` est contenu dans
   * `scope-admin@example.com`, ce qui ramènerait deux lignes (cf. #1891). On scope donc sur la
   * cellule email en correspondance exacte.
   */
  private userRow(email: string) {
    // Cellule email dont le texte est EXACTEMENT `email` (regex ancrée) : la colonne Email
    // rend uniquement l'adresse, donc `^email$` distingue `admin@example.com` de `scope-admin@example.com`.
    const escaped = email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return this.usersTable()
      .locator("tbody tr")
      .filter({
        has: this.page.locator("td", { hasText: new RegExp(`^${escaped}$`) }),
      });
  }

  /**
   * Ouvre le modal d'édition de l'utilisateur dont la LIGNE contient l'email.
   * (On scope à la ligne pour ne jamais éditer un autre compte — ex. l'admin — par erreur.)
   */
  async openEditUser(email: string): Promise<void> {
    this.editingUserEmail = email;
    await this.expectUserRow(email);
    const row = this.userRow(email);
    await row.getByTestId("admin-user-edit-btn").first().click();
    await expect(this.editModal()).toBeVisible();
    // Modal pleinement rendu (footer présent) avant toute interaction → évite les races de re-render.
    await expect(
      this.editModal().getByTestId("admin-save-perms-btn"),
    ).toBeVisible();
    // DsfrModal pose son focus initial ~100 ms APRÈS l'ouverture (setTimeout interne de
    // vue-dsfr) : interagir avant se fait voler le focus en pleine saisie — et Espace/Entrée
    // sur le bouton « Fermer » fermerait le modal « tout seul » (#1830). On attend que le
    // focus soit posé QUELQUE PART dans le modal (sans figer la cible exacte, interne à la lib).
    await expect
      .poll(() =>
        this.editModal().evaluate((el) => el.contains(document.activeElement)),
      )
      .toBe(true);
  }

  /**
   * Édite l'organisation d'un utilisateur via la recherche du modal et enregistre (#1830 :
   * la saisie ne doit pas perdre le focus et le modal doit rester ouvert pendant tout le flux).
   */
  async editUserOrganizationAndSave(
    email: string,
    orgSearch: string,
    orgPath: string,
  ): Promise<void> {
    await this.openEditUser(email);
    const orgField = this.editModal().getByTestId("user-organization-search");
    const input = orgField.locator("input").first();
    await input.click();
    await input.pressSequentially(orgSearch, { delay: 50 });
    // La saisie complète est bien dans le champ (aucun vol de focus pendant la frappe).
    await expect(input).toHaveValue(orgSearch);
    // Les résultats alimentent le select ; on choisit l'organisation par son chemin exact.
    await orgField.getByRole("combobox").selectOption({ label: orgPath });
    // Anti-#1830 : le modal est TOUJOURS ouvert après recherche + sélection.
    await expect(this.editModal()).toBeVisible();
    await this.saveUserEdit();
  }

  /**
   * Change le rôle et enregistre (PRM-04). On choisit un rôle **non-VISITOR** non coché :
   * sélectionner VISITOR masque le champ « périmètre » (`v-show`), ce qui décale la mise en page
   * et rend le bouton Enregistrer instable. Éviter ce rôle élimine le flaky (pas de re-render).
   */
  async changeRoleAndSave(): Promise<void> {
    const group = this.editModal().getByTestId("admin-level-radio");
    const target = group.locator('input[type=radio][value="CONTRIBUTOR"]');
    const id = await target.getAttribute("id");
    await group.locator(`label[for="${id}"]`).click();
    await expect(target).toBeChecked(); // attend la stabilisation du formulaire
    await this.saveUserEdit();
  }

  /** Bascule la 1ʳᵉ permission additionnelle et enregistre (PRM-05). */
  async toggleAdditionalPermissionAndSave(): Promise<void> {
    const box = this.editModal()
      .getByTestId("additional-permissions-checkbox")
      .locator("input[type=checkbox]")
      .first();
    const current = await box.isChecked();
    await box.setChecked(!current, { force: true });
    await expect(box).toBeChecked({ checked: !current }); // attend la stabilisation du formulaire
    await this.saveUserEdit();
  }

  /** Enregistre l'édition utilisateur : un seul clic (pas de re-clic qui rouvrirait un modal fermé). */
  private async saveUserEdit(): Promise<void> {
    const save = this.editModal().getByTestId("admin-save-perms-btn");
    await expect(save).toBeVisible();
    await expect(save).toBeEnabled();
    await this.confirmPersonalEdit(
      save,
      `Confirmer la modification de l'utilisateur « ${this.editingUserEmail} » ?`,
    );
    await this.expectToaster(/mis à jour avec succès/i);
  }

  /**
   * Édite le rôle d'un utilisateur cible et enregistre (SCP-03 : un admin scopé édite un user de son
   * périmètre). Réussite = toast de succès, donc le périmètre du requérant a autorisé l'édition.
   */
  async editUserRoleWithinScopeAndSave(email: string): Promise<void> {
    await this.openEditUser(email);
    await this.changeRoleAndSave();
  }

  private matrixPanel = () => this.byTestId("panel-app-perms-matrix");

  /** Ouvre l'onglet « Matrice des permissions » et attend le panneau + la table. */
  async openPermsMatrixTab(): Promise<void> {
    await this.switchToTheme("rights");
    await this.adminTabs()
      .getByRole("tab", { name: "Matrice des permissions" })
      .click();
    await expect(this.matrixPanel()).toBeVisible();
    await expect(this.permsTable()).toBeVisible();
  }

  async expectPermsMatrixEditable(): Promise<void> {
    await expect(this.permsTable()).toBeVisible();
    await expect(this.permsSave()).toBeVisible();
  }

  private permsLegend = () => this.byTestId("role-matrix-legend");

  /**
   * Vérifie que l’aide au clavier est visible et qu’elle précède la table
   * dans le DOM — donc affichée au-dessus (PRM-13). Purement en lecture, aucune donnée requise.
   */
  async expectPermsMatrixLegendVisible(): Promise<void> {
    await expect(this.permsLegend()).toBeVisible();
    await expect(this.permsLegend()).toContainText(/Tabulation/i);
    // `xpath=following::` : n'a de résultat que si la table suit la légende dans le DOM.
    await expect(
      this.permsLegend().locator(
        'xpath=following::*[@data-testid="role-matrix-table"]',
      ),
    ).toHaveCount(1);
  }

  async previewAndCancelMatrixEdit() {
    const cell = this.permsTable()
      .getByTestId(/-Compliance$/)
      .first();
    const select = cell.getByRole("combobox");
    const previous = await select.inputValue();
    const target = previous === "Write" ? "Read" : "Write";
    await select.selectOption(target);
    await expect(select).toHaveValue(target);
    await expect(cell).toContainText("Modifié");
    await this.permsSave().click();
    await expect(this.byTestId("role-matrix-preview")).toContainText(
      "Conformités",
    );
    await this.byTestId("role-matrix-back").click();
    await this.byTestId("role-matrix-cancel").click();
    await expect(select).toHaveValue(previous);
    await expect(this.permsSave()).toBeDisabled();
  }

  async openActorTypesTab() {
    await this.switchToTheme("rights");
    await this.adminTabs()
      .getByRole("tab", { name: "Types d’acteurs" })
      .click();
    await expect(this.byTestId("admin-actor-types-table")).toBeVisible();
  }

  async openMatrixFromActorType(
    actorTypeId: string,
    roleId: string,
  ): Promise<void> {
    await this.byTestId(`actor-type-rights-${actorTypeId}`).click();
    const dialog = this.page.getByRole("dialog", {
      name: /^Droits hérités de/,
    });
    await dialog
      .getByRole("link", {
        name: /^Voir le rôle .* dans la matrice des permissions/,
      })
      .click();
    await expect(dialog).toBeHidden();
    await this.expectSelectedTab("Matrice des permissions");
    await expect(
      this.byTestId(`role-matrix-row-${roleId}`).getByRole("rowheader"),
    ).toBeFocused();
  }

  async editRoleCompliance(
    id: string,
    level: "Read" | "Write",
    change: string,
    impact?: { included: string[]; excluded: string },
  ) {
    const detail = this.byTestId("admin-role-type-detail-modal");
    await detail.getByTestId("role-edit").click();
    await expect(detail).toBeHidden();
    const row = this.byTestId(`role-matrix-row-${id}`);
    await expect(row.getByRole("rowheader")).toBeFocused();
    const select = row
      .getByTestId(`role-matrix-${id}-Compliance`)
      .getByRole("combobox");
    await select.selectOption(level);
    await this.permsSave().click();
    const preview = this.byTestId("role-matrix-preview");
    await expect(
      preview.getByTestId("role-perm-value-Compliance"),
    ).toContainText(change);
    if (impact) {
      for (const name of impact.included)
        await expect(preview).toContainText(name);
      await expect(preview).not.toContainText(impact.excluded);
    }
    await preview.getByTestId("role-matrix-confirm").click();
    await expect(preview).toBeHidden();
    await expect(this.byTestId("role-matrix-status")).toContainText(
      "enregistrées",
    );
    await expect(select).toHaveValue(level);
  }

  async grantComplianceRead(role: { id: string; code: string }) {
    await this.openRoleTypesTab();
    await this.openRoleTypeDetail(role.code);
    await this.editRoleCompliance(
      role.id,
      "Read",
      "Aucun droit → Lecture seule",
    );
  }

  /** Vérifie qu'on n'est PAS sur la page admin (cas non-admin). */
  async expectAccessDenied(): Promise<void> {
    await expect(this.page).not.toHaveURL(/\/administration/);
  }

  // --- Impersonation (#1764) ---

  private impersonationBanner = () => this.byTestId("impersonation-banner");

  /** Impersonne l'utilisateur dont la LIGNE contient l'email (recharge l'app sous son identité). */
  async impersonateUser(email: string): Promise<void> {
    await this.expectUserRow(email);
    const row = this.userRow(email);
    const impersonated = this.page
      .waitForResponse(
        (r) =>
          /\/users\/[^/]+\/impersonate$/.test(r.url()) &&
          r.request().method() === "POST",
        { timeout: 10_000 },
      )
      .catch(() => null);
    await row.getByTestId("admin-user-impersonate-btn").first().click();
    await impersonated;
  }

  /** Vérifie que le bandeau d'impersonation est affiché pour `email`. */
  async expectImpersonationBanner(email: string): Promise<void> {
    await expect(this.impersonationBanner()).toBeVisible();
    await expect(this.impersonationBanner()).toContainText(email);
  }

  /** Vérifie qu'aucun bouton d'impersonation n'est proposé sur la ligne de `email` (ex. soi-même). */
  async expectImpersonateUnavailable(email: string): Promise<void> {
    await this.expectUserRow(email);
    const row = this.userRow(email);
    await expect(row.getByTestId("admin-user-impersonate-btn")).toHaveCount(0);
  }

  /**
   * Vérifie que `email` est INTROUVABLE dans la liste, recherche à l'appui.
   * Depuis #2230/#2327 un admin scopé ne liste que les utilisateurs de son périmètre : une cible
   * hors périmètre n'est plus « affichée sans bouton », elle n'est plus listée du tout.
   *
   * L'assertion porte d'abord sur le message de statut : sans lui le test serait satisfait d'avance
   * (la table ne contient déjà pas la cible AVANT la recherche), et un filtre resté sans effet
   * passerait inaperçu. « Aucune donnée ne correspond » prouve que la requête a abouti à 0 résultat.
   */
  async expectUserAbsent(email: string): Promise<void> {
    await this.searchUser(email);
    await expect(this.byTestId("admin-users-status")).toContainText(
      /aucune donnée ne correspond/i,
    );
    await expect(this.usersTable()).not.toContainText(email);
  }

  /** Recharge la page et vérifie que l'impersonation de `email` est toujours active. */
  async expectImpersonationPersistsAfterReload(email: string): Promise<void> {
    await this.page.reload();
    await this.expectImpersonationBanner(email);
  }

  /** Arrête l'impersonation depuis le bandeau (recharge l'app sous l'identité admin). */
  async stopImpersonation(): Promise<void> {
    await this.byTestId("impersonation-stop-btn").click();
  }

  /** Nettoyage d'un compte de test isolé, y compris après un échec avant impersonation. */
  async stopImpersonationIfActive(): Promise<void> {
    if (!(await this.impersonationBanner().isVisible())) return;
    await this.stopImpersonation();
    await this.expectNotImpersonating();
  }

  /** Vérifie que plus aucune impersonation n'est en cours. */
  async expectNotImpersonating(): Promise<void> {
    await expect(this.impersonationBanner()).toBeHidden();
  }

  // --- Onglet « Organisations » (ADM-01 to ADM-04) ---

  private orgsTable = () => this.byTestId("admin-organizations-table");
  private orgsSearch = () => this.byTestId("admin-organizations-search");

  async openOrganizationsTab(): Promise<void> {
    await this.switchToTheme("users");
    await this.adminTabs()
      .getByRole("tab", { name: /organisations/i })
      .click();
    await expect(this.orgsTable()).toBeVisible();
  }

  // --- Onglet « Journal des actions » (#2061, #2228) ---

  private actionLogsTable = () => this.byTestId("admin-action-logs-table");
  private actionLogsSearch = () => this.byTestId("admin-action-logs-search");

  async openActionLogsTab(): Promise<void> {
    await this.switchToTheme("management");
    await this.adminTabs()
      .getByRole("tab", { name: /journal des actions/i })
      .click();
    await expect(
      this.actionLogsTable().or(this.byTestId("admin-action-logs-loading")),
    ).toBeVisible();
  }

  async searchActionLogs(value: string): Promise<void> {
    const expected = value.trim();
    const waitForLogs = this.page.waitForResponse((response) => {
      if (response.request().method() !== "GET") return false;
      const url = new URL(response.url());
      if (url.pathname !== "/api/v2/action-logs") return false;
      return (url.searchParams.get("search") ?? "") === expected;
    });
    await this.actionLogsSearch().locator("input").fill(value);
    await this.actionLogsSearch()
      .getByRole("button", { name: /rechercher/i })
      .click();
    await waitForLogs;
  }

  async filterActionLogs(filters: {
    method?: "POST" | "PATCH" | "PUT" | "DELETE" | "";
    userEmail?: string;
    impersonatorEmail?: string;
    impersonatedOnly?: boolean;
  }): Promise<void> {
    const waitForFilteredLogs = this.page.waitForResponse((response) => {
      if (response.request().method() !== "GET") return false;
      const url = new URL(response.url());
      if (url.pathname !== "/api/v2/action-logs") return false;
      if (
        filters.method !== undefined &&
        (url.searchParams.get("method") ?? "") !== filters.method
      ) {
        return false;
      }
      if (
        filters.userEmail !== undefined &&
        (url.searchParams.get("userEmail") ?? "") !== filters.userEmail.trim()
      ) {
        return false;
      }
      if (
        filters.impersonatorEmail !== undefined &&
        (url.searchParams.get("impersonatorEmail") ?? "") !==
          filters.impersonatorEmail.trim()
      ) {
        return false;
      }
      if (filters.impersonatedOnly !== undefined) {
        const expected = filters.impersonatedOnly ? "true" : "";
        if ((url.searchParams.get("impersonatedOnly") ?? "") !== expected) {
          return false;
        }
      }
      return true;
    });

    if (filters.method !== undefined) {
      await this.byTestId("admin-action-logs-method").selectOption(
        filters.method,
      );
    }
    if (filters.userEmail !== undefined) {
      await this.byTestId("admin-action-logs-user-email").fill(
        filters.userEmail,
      );
    }
    if (filters.impersonatorEmail !== undefined) {
      await this.byTestId("admin-action-logs-impersonator-email").fill(
        filters.impersonatorEmail,
      );
    }
    if (filters.impersonatedOnly !== undefined) {
      const checkbox = this.byTestId(
        "admin-action-logs-impersonated-only",
      ).locator('input[type="checkbox"]');
      if (filters.impersonatedOnly) {
        await this.checkDsfrCheckbox(checkbox);
      } else if (await checkbox.isChecked()) {
        const id = await checkbox.getAttribute("id");
        if (id) {
          await this.page.locator(`label[for="${id}"]`).click();
        } else {
          await checkbox.uncheck();
        }
        await expect(checkbox).not.toBeChecked();
      }
    }

    await waitForFilteredLogs;
  }

  async expectTechnologyAccessLog(email: string): Promise<void> {
    const row = this.actionLogsTable()
      .getByRole("row")
      .filter({ hasText: email })
      .filter({ hasText: "/technologies/end-of-life" })
      .first();
    await expect(row).toContainText(
      "Consulter les technologies · Périmètre global",
    );
    await expect(row).toContainText("(via admin@example.com)");
  }

  async searchOrganization(value: string): Promise<void> {
    const refetch = this.page
      .waitForResponse(
        (r) =>
          /\/organizations\?/.test(r.url()) && r.request().method() === "GET",
        { timeout: 10_000 },
      )
      .catch(() => null);
    await this.orgsSearch().locator("input").fill(value);
    await refetch;
  }

  private visibleDialog() {
    return this.page.locator("dialog[open]").first();
  }

  async createOrganization(path: string, sigle?: string): Promise<void> {
    await this.byTestId("admin-create-organization-btn").click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Chemin/i).fill(path);
    if (sigle) {
      await dialog.getByLabel(/Sigle/i).fill(sigle);
    }
    await dialog.getByRole("button", { name: /Enregistrer/i }).click();
    await this.expectToaster(/créée avec succès/i);
  }

  async expectOrganizationRow(path: string): Promise<void> {
    await this.searchOrganization(path);
    await expect(this.orgsTable()).toContainText(path);
  }

  async editOrganization(orgPath: string, newSigle: string): Promise<void> {
    await this.searchOrganization(orgPath);
    const row = this.orgsTable().locator("tr", { hasText: orgPath });
    await row.getByTestId("admin-organization-edit-btn").click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Sigle/i).fill(newSigle);
    await dialog.getByRole("button", { name: /Enregistrer/i }).click();
    await this.expectToaster(/mise à jour avec succès/i);
  }

  async addMaiaReference(orgPath: string, ref: string): Promise<void> {
    await this.searchOrganization(orgPath);
    const row = this.orgsTable().locator("tr", { hasText: orgPath });
    await row.getByTestId("admin-organization-edit-btn").click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Ajouter une référence MAIA/i).fill(ref);
    await dialog.getByTestId("organization-maia-reference-add-btn").click();
    await this.expectToaster(/Référence MAIA ajoutée/i);
  }

  async deleteMaiaReference(orgPath: string): Promise<void> {
    const dialog = this.visibleDialog();
    if (!(await dialog.isVisible().catch(() => false))) {
      await this.searchOrganization(orgPath);
      const row = this.orgsTable().locator("tr", { hasText: orgPath });
      await row.getByTestId("admin-organization-edit-btn").click();
      await expect(this.visibleDialog()).toBeVisible();
    }
    await this.visibleDialog()
      .getByTestId("organization-maia-reference-delete-btn")
      .first()
      .click();
    await this.expectToaster(/Référence MAIA supprimée/i);
  }

  async deleteOrganization(orgPath: string): Promise<void> {
    await this.searchOrganization(orgPath);
    const row = this.orgsTable().locator("tr", { hasText: orgPath });
    await row.getByTestId("admin-organization-delete-btn").click();
    await expect(this.byTestId("admin-delete-confirm-btn")).toBeVisible();
    await this.byTestId("admin-delete-confirm-btn").click();
    await this.expectToaster(/supprimée avec succès/i);
  }

  async expectOrganizationAbsent(path: string): Promise<void> {
    await this.searchOrganization(path);
    await expect(this.orgsTable()).not.toContainText(path);
  }

  // --- Onglet « Tags » (ADM-05) ---

  private tagsTable = () => this.byTestId("admin-tags-table");

  async openTagsTab(): Promise<void> {
    await this.switchToTheme("management");
    await this.adminTabs().getByRole("tab", { name: /tags/i }).click();
    await expect(this.tagsTable()).toBeVisible();
  }

  async createTag(name: string): Promise<void> {
    await this.byTestId("admin-create-tag-btn").click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Nom du tag/i).fill(name);
    await dialog.getByRole("button", { name: /Enregistrer/i }).click();
    await this.expectToaster(/Tag créé avec succès/i);
  }

  async searchTag(value: string): Promise<void> {
    const refetch = this.page
      .waitForResponse(
        (r) => /\/tags\?/.test(r.url()) && r.request().method() === "GET",
        { timeout: 10_000 },
      )
      .catch(() => null);
    await this.byTestId("admin-tag-search").locator("input").fill(value);
    await refetch;
  }

  async expectTagRow(name: string): Promise<void> {
    await this.searchTag(name);
    await expect(this.tagsTable()).toContainText(name);
  }

  async editTag(name: string, newName: string): Promise<void> {
    await this.searchTag(name);
    const row = this.tagsTable().locator("tr", { hasText: name });
    await row.getByTestId("admin-tag-edit-btn").click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Nom du tag/i).fill(newName);
    await dialog.getByRole("button", { name: /Enregistrer/i }).click();
    await this.expectToaster(/Tag mis à jour avec succès/i);
  }

  async deleteTag(name: string): Promise<void> {
    await this.searchTag(name);
    const row = this.tagsTable().locator("tr", { hasText: name });
    await row.getByTestId("admin-tag-delete-btn").click();
    await expect(this.byTestId("admin-delete-confirm-btn")).toBeVisible();
    await this.byTestId("admin-delete-confirm-btn").click();
    await this.expectToaster(/Tag supprimé avec succès/i);
  }

  // --- Onglet « Sources de noms alternatifs » (ADM-06) ---

  private labelSourcesTable = () => this.byTestId("admin-label-sources-table");

  async openLabelSourcesTab(): Promise<void> {
    await this.switchToTheme("management");
    await this.adminTabs()
      .getByRole("tab", { name: /sources/i })
      .click();
    await expect(this.labelSourcesTable()).toBeVisible();
  }

  async createLabelSource(source: string): Promise<void> {
    await this.byTestId("admin-create-label-source-btn").click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Valeur de la source/i).fill(source);
    await dialog.getByRole("button", { name: /Enregistrer/i }).click();
    await this.expectToaster(/Source créée avec succès/i);
  }

  async searchLabelSource(value: string): Promise<void> {
    const refetch = this.page
      .waitForResponse(
        (r) =>
          /\/label-sources\?/.test(r.url()) && r.request().method() === "GET",
        { timeout: 10_000 },
      )
      .catch(() => null);
    await this.byTestId("admin-label-source-search")
      .locator("input")
      .fill(value);
    await refetch;
  }

  async expectLabelSourceRow(source: string): Promise<void> {
    await this.searchLabelSource(source);
    await expect(this.labelSourcesTable()).toContainText(source);
  }

  async expectCurrentLabelSourceRow(source: string): Promise<void> {
    await expect(this.labelSourcesTable()).toContainText(source);
  }

  async expectNoLabelSourceResults(): Promise<void> {
    await expect(this.labelSourcesTable()).toContainText(
      "Aucune donnée ne correspond à votre recherche.",
    );
  }

  async editLabelSource(source: string, newSource: string): Promise<void> {
    await this.searchLabelSource(source);
    const row = this.labelSourcesTable().locator("tr", {
      hasText: source,
    });
    await row.getByTestId("admin-label-source-edit-btn").click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Valeur de la source/i).fill(newSource);
    await dialog.getByRole("button", { name: /Enregistrer/i }).click();
    await this.expectToaster(/Source mise à jour avec succès/i);
  }

  async deleteLabelSource(source: string): Promise<void> {
    await this.searchLabelSource(source);
    const row = this.labelSourcesTable().locator("tr", {
      hasText: source,
    });
    await row.getByTestId("admin-label-source-delete-btn").click();
    await expect(this.byTestId("admin-delete-confirm-btn")).toBeVisible();
    await this.byTestId("admin-delete-confirm-btn").click();
    await this.expectToaster(/Source supprimée avec succès/i);
  }

  // --- Onglet « Campagnes dette IT » (ADM-07) ---

  private campaignsTable = () => this.byTestId("admin-campaigns-table");

  async openCampaignsTab(): Promise<void> {
    await this.switchToTheme("campaigns");
    await this.adminTabs()
      .getByRole("tab", { name: /campagnes dette/i })
      .click();
    await expect(this.campaignsTable()).toBeVisible();
  }

  async createCampaign(year: number, label?: string): Promise<void> {
    await this.byTestId("admin-create-campaign-btn").click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Millésime/i).fill(String(year));
    if (label) {
      await dialog.getByLabel(/Libellé/i).fill(label);
    }
    await dialog.getByRole("button", { name: /Enregistrer/i }).click();
    await this.expectToaster(/Campagne créée avec succès/i);
  }

  async expectCampaignRow(year: number): Promise<void> {
    await expect(this.campaignsTable()).toContainText(String(year));
  }

  async deleteCampaign(year: number): Promise<void> {
    const row = this.campaignsTable().locator("tr", { hasText: String(year) });
    await row.getByTestId("admin-campaign-delete-btn").click();
    await expect(
      this.byTestId("admin-campaign-delete-confirm-btn"),
    ).toBeVisible();
    await this.byTestId("admin-campaign-delete-confirm-btn").click();
    await this.expectToaster(/Campagne supprimée avec succès/i);
  }

  // --- Onglet « Directions métier » (ADM-22, ADM-23) ---

  private businessDivisionsTable = () =>
    this.byTestId("admin-business-divisions-table");

  async openBusinessDivisionsTab(): Promise<void> {
    await this.switchToTheme("users");
    await this.adminTabs()
      .getByRole("tab", { name: /directions métier/i })
      .click();
    await expect(this.businessDivisionsTable()).toBeVisible();
  }

  async searchBusinessDivision(value: string): Promise<void> {
    const refetch = this.page
      .waitForResponse(
        (r) =>
          /\/business-division\?/.test(r.url()) &&
          r.request().method() === "GET",
        { timeout: 10_000 },
      )
      .catch(() => null);
    await this.byTestId("admin-business-division-search")
      .locator("input")
      .fill(value);
    await refetch;
  }

  async createBusinessDivision(label: string): Promise<void> {
    await this.byTestId("admin-create-business-division-btn").click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Nom de la direction métier/i).fill(label);
    await dialog.getByRole("button", { name: /Enregistrer/i }).click();
    await this.expectToaster(/Direction métier créée avec succès/i);
  }

  async expectBusinessDivisionRow(label: string): Promise<void> {
    await this.searchBusinessDivision(label);
    await expect(this.businessDivisionsTable()).toContainText(label);
  }

  async editBusinessDivision(label: string, newLabel: string): Promise<void> {
    await this.searchBusinessDivision(label);
    const row = this.businessDivisionsTable().locator("tr", {
      hasText: label,
    });
    await row.getByTestId("admin-business-division-edit-btn").click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Nom de la direction métier/i).fill(newLabel);
    await dialog.getByRole("button", { name: /Enregistrer/i }).click();
    await this.expectToaster(/Direction métier mise à jour avec succès/i);
  }

  async deleteBusinessDivision(label: string): Promise<void> {
    await this.searchBusinessDivision(label);
    const row = this.businessDivisionsTable().locator("tr", {
      hasText: label,
    });
    await row.getByTestId("admin-business-division-delete-btn").click();
    await expect(
      this.byTestId("admin-business-division-delete-confirm-btn"),
    ).toBeVisible();
    await this.byTestId("admin-business-division-delete-confirm-btn").click();
    await this.expectToaster(/Direction métier supprimée avec succès/i);
  }

  /** Rattache (ou détache avec un libellé vide) une direction métier via la modale d'édition d'organisation. */
  async attachBusinessDivisionToOrganization(
    orgPath: string,
    divisionLabel: string,
  ): Promise<void> {
    await this.searchOrganization(orgPath);
    const row = this.orgsTable().locator("tr", { hasText: orgPath });
    await row.getByTestId("admin-organization-edit-btn").click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog
      .getByTestId("organization-business-division-select")
      .selectOption({ label: divisionLabel || "Aucune direction métier" });
    await dialog.getByRole("button", { name: /Enregistrer/i }).click();
    await this.expectToaster(/mise à jour avec succès/i);
  }

  async expectOrganizationBusinessDivision(
    orgPath: string,
    divisionLabel: string,
  ): Promise<void> {
    await this.searchOrganization(orgPath);
    const row = this.orgsTable().locator("tr", { hasText: orgPath });
    await expect(row).toContainText(divisionLabel);
  }

  // --- Onglet « Batch de données » : synchronisation MAIA (#1825, MAI-04) ---
  async openBatchDataTab(): Promise<void> {
    await this.switchToTheme("management");
    await this.adminTabs()
      .getByRole("tab", { name: "Batch de données" })
      .click();
    await expect(this.byTestId("admin-actor-maia-batch-btn")).toBeVisible();
  }

  /** Lance la synchronisation des acteurs avec MAIA et vérifie le retour (MAI-04). */
  async runMaiaActorBatchAndExpectToast(): Promise<void> {
    await this.byTestId("admin-actor-maia-batch-btn").click();
    await this.expectToaster(/Batch MAIA lancé en tâche de fond/i);
  }

  // --- Onglet « Batch de données » : import Excel générique (#751/#753, ADM-08..12) ---

  /** Sélectionne le classeur Excel et lance l'import, puis attend l'affichage du rapport. */
  async importExcel(file: {
    name: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<void> {
    await this.byTestId("admin-import-file").setInputFiles({
      name: file.name,
      mimeType: file.mimeType,
      buffer: file.buffer,
    });
    await this.byTestId("admin-import-submit").click();
    await expect(this.byTestId("admin-import-report")).toBeVisible();
  }

  // --- Onglet « Gestion des acteurs » (ADM-17 à ADM-21) ---

  private actorsTable = () => this.byTestId("admin-actors-table");
  private actorSearch = () => this.byTestId("admin-actor-search");

  private async waitForActors(
    search: string | null,
    action: () => Promise<void>,
  ): Promise<void> {
    const [response] = await Promise.all([
      this.page.waitForResponse((res) => {
        const url = new URL(res.url());
        return (
          res.request().method() === "GET" &&
          url.pathname.endsWith("/actors") &&
          url.searchParams.get("search") === search
        );
      }),
      action(),
    ]);
    expect([200, 304]).toContain(response.status());
    await expect(this.actorsTable()).toBeVisible();
  }

  async openActorsTab(): Promise<void> {
    await this.switchToTheme("users");
    // Une saisie avant le premier chargement peut déclencher deux recherches
    // identiques et réinitialiser une modale déjà ouverte.
    await this.waitForActors(null, () =>
      this.adminTabs()
        .getByRole("tab", { name: /gestion des acteurs/i })
        .click(),
    );
    await expect(this.byTestId("admin-actors-title")).toBeVisible();
  }

  async searchActor(value: string): Promise<void> {
    const input = this.actorSearch().locator("input");
    if ((await input.inputValue()) === value) return;
    await this.waitForActors(value, () => input.fill(value));
  }

  async expectActorRow(email: string): Promise<void> {
    await this.searchActor(email);
    await expect(this.actorsTable()).toContainText(email);
  }

  async expectActorAbsent(email: string): Promise<void> {
    await this.searchActor(email);
    await expect(this.actorsTable()).not.toContainText(email);
  }

  private actorRow(email: string) {
    return this.actorsTable().locator("tr", { hasText: email });
  }

  /** Modifie un acteur unique et vérifie le nom après rechargement (ADM-18). */
  async editActorAndSave(
    email: string,
    newLastname: string,
    organizationId: string,
  ): Promise<void> {
    await this.expectActorRow(email);
    const row = this.actorRow(email);
    await row.getByTestId("admin-actor-edit-btn").click();
    const form = this.visibleDialog().getByTestId("actor-form");
    await expect(form).toBeVisible();
    // Le select obligatoire reste vide jusqu'au chargement de l'organisation.
    await expect(
      form.getByTestId("actor-organization").getByRole("combobox"),
    ).toHaveValue(organizationId);
    const lastname = form.getByLabel("Nom", { exact: true });
    await lastname.fill(newLastname);
    await expect(lastname).toHaveValue(newLastname);
    await this.confirmPersonalEdit(
      form.getByRole("button", { name: "Enregistrer", exact: true }),
      "Confirmer la modification des coordonnées de cet acteur ?",
      [newLastname, email],
    );
    await this.expectToaster(/mis à jour avec succès/i);
    await expect(
      row.getByRole("cell", { name: newLastname, exact: true }),
    ).toBeVisible();
  }

  /** Ouvre le modal de suppression d'un acteur unique, confirme (ADM-19). */
  async deleteActorAndConfirm(email: string): Promise<void> {
    await this.expectActorRow(email);
    const row = this.actorRow(email);
    await row.getByTestId("admin-actor-delete-btn").first().click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByTestId("admin-actor-delete-confirm-btn").click();
    await this.expectToaster(/supprimé avec succès/i);
  }

  /** Ouvre le modal « Modifier tous » par email, change le prénom, enregistre (ADM-20). */
  async editAllActorsAndSave(
    email: string,
    newFirstname: string,
  ): Promise<void> {
    await this.expectActorRow(email);
    const row = this.actorRow(email);
    await row.getByTestId("admin-actor-edit-all-btn").first().click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Prénom").fill(newFirstname);
    await this.confirmPersonalEdit(
      dialog.getByTestId("admin-actor-save-all-btn"),
      "Confirmer la modification des acteurs avec l'email",
      [email, newFirstname],
    );
    await this.expectToaster(/acteur\(s\) mis à jour avec succès/i);
  }

  /** Ouvre le modal « Supprimer tous » par email, confirme (ADM-21). */
  async deleteAllActorsAndConfirm(email: string): Promise<void> {
    await this.expectActorRow(email);
    const row = this.actorRow(email);
    await row.getByTestId("admin-actor-delete-all-btn").first().click();
    const dialog = this.visibleDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByTestId("admin-actor-delete-all-confirm-btn").click();
    await this.expectToaster(/acteur\(s\) supprimé\(s\) avec succès/i);
  }

  /** Vérifie le résumé du rapport d'exécution (créés / mis à jour / erreurs). */
  async expectImportReportSummary(text: string | RegExp): Promise<void> {
    await expect(this.byTestId("admin-import-report-summary")).toContainText(
      text,
    );
  }

  /** Vérifie que le rapport d'exécution est téléchargeable. */
  async expectImportReportDownloadable(): Promise<void> {
    await expect(this.byTestId("admin-import-report-download")).toBeVisible();
  }

  async expectImportHtmlBetaExport(available: boolean): Promise<void> {
    const button = this.byTestId("admin-import-report-download-html");
    if (!available) {
      await expect(button).toHaveCount(0);
      return;
    }
    await expect(button).toBeVisible();
    await expect(button.getByText("Bêta", { exact: true })).toBeVisible();
    await expect(button).toHaveAccessibleName(
      /Télécharger le rapport HTML Bêta/i,
    );
  }

  async downloadImportReport(format: "csv" | "html") {
    const [download] = await Promise.all([
      this.page.waitForEvent("download"),
      this.byTestId(
        format === "csv"
          ? "admin-import-report-download"
          : "admin-import-report-download-html",
      ).click(),
    ]);
    return download;
  }

  async expectImportHtmlRevocationBeforeDownload(): Promise<void> {
    let downloads = 0;
    const onDownload = () => {
      downloads++;
    };
    this.page.on("download", onDownload);
    try {
      const [response] = await Promise.all([
        this.page.waitForResponse(
          (res) =>
            new URL(res.url()).pathname === "/api/v2/users/me" &&
            res.request().method() === "GET",
        ),
        this.byTestId("admin-import-report-download-html").click(),
      ]);
      expect(response.ok()).toBe(true);
      await this.expectImportHtmlBetaExport(false);
      expect(downloads).toBe(0);
    } finally {
      this.page.off("download", onDownload);
    }
  }

  /** Vérifie que le détail du rapport (par ligne) contient un texte (ex. motif d'erreur). */
  async expectImportReportContains(text: string | RegExp): Promise<void> {
    await expect(this.byTestId("admin-import-report")).toContainText(text);
  }

  // --- Types de rôles fonctionnels (#3474, #3475) ---

  private async expectRoleTypesLoaded(): Promise<void> {
    await expect(this.byTestId("admin-role-types-status")).toHaveText(
      /^(?:\d+ types? de rôles?|Aucun type de rôle enregistré)\.$/,
    );
  }

  async openRoleTypesTab(): Promise<void> {
    const response = this.page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname.endsWith("/role-types") &&
        res.request().method() === "GET",
      { timeout: 60_000 },
    );
    await this.switchToTheme("rights");
    await this.adminTabs()
      .getByRole("tab", { name: "Types de rôles", exact: true })
      .click();
    expect([200, 304]).toContain((await response).status());
    await expect(this.byTestId("admin-role-types-title")).toBeVisible();
    await this.expectRoleTypesLoaded();
  }

  async createRoleTypeFromModal(
    input: { code: string; label: string; description?: string },
    expectedStatus: 201 | 409 = 201,
  ): Promise<void> {
    await this.byTestId("admin-role-type-create-btn").click();
    const modal = this.byTestId("admin-role-type-create-modal");
    await expect(modal).toBeVisible();
    await modal.getByLabel(/Code \(obligatoire\)/i).fill(input.code);
    await modal.getByLabel(/Libellé \(obligatoire\)/i).fill(input.label);
    if (input.description) {
      await modal.getByLabel(/^Description/i).fill(input.description);
    }
    const created = this.page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname.endsWith("/role-types") &&
        res.request().method() === "POST",
    );
    await modal.getByRole("button", { name: "Créer le rôle" }).click();
    expect((await created).status()).toBe(expectedStatus);
    if (expectedStatus === 409) {
      await expect(modal).toContainText(
        "Un type de rôle portant ce code existe déjà.",
      );
      await modal.getByRole("button", { name: "Annuler" }).click();
    }
    await expect(modal).toBeHidden();
  }

  async expectRoleTypeSummaryRow(expected: {
    code: string;
    label: string;
    description: string;
    actorTypesCount: number;
  }): Promise<void> {
    await expect(this.byTestId(`role-type-code-${expected.code}`)).toHaveText(
      expected.code,
    );
    await expect(this.byTestId(`role-type-label-${expected.code}`)).toHaveText(
      expected.label,
    );
    await expect(
      this.byTestId(`role-type-description-${expected.code}`),
    ).toHaveText(expected.description);
    await expect(
      this.byTestId(`role-type-actor-count-${expected.code}`),
    ).toHaveText(String(expected.actorTypesCount));
  }

  async openRoleTypeDetail(
    code: string,
    expected?: { label: string; description: string },
  ): Promise<Locator> {
    const detailLoaded = this.page.waitForResponse(
      (res) =>
        /\/role-types\/[^/]+$/.test(new URL(res.url()).pathname) &&
        res.request().method() === "GET",
    );
    await this.byTestId(`admin-role-type-detail-btn-${code}`).click();
    expect((await detailLoaded).status()).toBe(200);
    const modal = this.byTestId("admin-role-type-detail-modal");
    await expect(modal).toBeVisible();
    if (expected) {
      await expect(modal.getByTestId("role-type-detail-label")).toHaveText(
        expected.label,
      );
      await expect(
        modal.getByTestId("role-type-detail-description"),
      ).toHaveText(expected.description);
    }
    return modal;
  }

  async expectEmptyRole(code: string): Promise<void> {
    const modal = await this.openRoleTypeDetail(code);
    await expect(modal.getByTestId("role-type-detail-description")).toHaveText(
      "Aucune description renseignée.",
    );
    await expect(
      modal.getByTestId("role-type-detail-actor-types"),
    ).toContainText("Aucun type d'acteur associé");
    await expect(modal.getByTestId(/^role-perm-value-/)).toHaveText(
      Array(10).fill("Aucun droit"),
    );
    await this.page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
  }

  async expectInheritedRights(
    actorTypeId: string,
    role: { label: string; code: string },
    compliance: string,
    followRole = false,
  ): Promise<void> {
    await this.byTestId(`role-matrix-actor-${actorTypeId}`).click();
    const modal = this.page.getByRole("dialog", {
      name: "Droits du type d’acteur",
    });
    await expect(modal).toContainText(`${role.label} (${role.code})`);
    await expect(modal.getByTestId("role-perm-value-Compliance")).toHaveText(
      compliance,
    );
    await expect(
      modal.getByTestId("role-permissions-table").getByRole("button"),
    ).toHaveCount(0);
    if (followRole) {
      await modal
        .getByRole("link", { name: `Paramétrer le rôle ${role.label}` })
        .click();
      const detail = this.byTestId("admin-role-type-detail-modal");
      await expect(detail.getByTestId("role-type-detail-code")).toHaveText(
        role.code,
      );
      await expect(detail.getByTestId("role-perm-value-Compliance")).toHaveText(
        compliance,
      );
      await this.page.keyboard.press("Escape");
      await expect(detail).toBeHidden();
      await expect(this.byTestId("admin-role-types-title")).toBeFocused();
    } else {
      await this.page.keyboard.press("Escape");
    }
    await expect(modal).toBeHidden();
  }

  async editRoleTypeDetail(
    input: { label: string; description: string },
    cancel = false,
  ): Promise<void> {
    const modal = this.byTestId("admin-role-type-detail-modal");
    await modal.getByRole("button", { name: "Modifier", exact: true }).click();
    await modal.getByLabel("Libellé (obligatoire)").fill(input.label);
    await modal
      .getByLabel("Description", { exact: true })
      .fill(input.description);
    if (cancel) {
      await modal.getByRole("button", { name: "Annuler", exact: true }).click();
      return;
    }
    const saved = this.page.waitForResponse(
      (response) =>
        /\/role-types\/[^/]+$/.test(new URL(response.url()).pathname) &&
        response.request().method() === "PATCH",
    );
    await modal
      .getByRole("button", { name: "Enregistrer", exact: true })
      .click();
    expect((await saved).status()).toBe(200);
    await expect(modal.getByTestId("role-type-detail-label")).toHaveText(
      input.label,
    );
  }

  async renameRoleFromRow(code: string, label: string) {
    const trigger = this.byTestId(`admin-role-type-edit-btn-${code}`);
    await trigger.click();
    const modal = this.byTestId("admin-role-type-detail-modal");
    await modal.getByLabel("Libellé (obligatoire)").fill(label);
    await modal
      .getByRole("button", { name: "Enregistrer", exact: true })
      .click();
    await expect(modal).toBeHidden();
    await expect(this.byTestId(`role-type-label-${code}`)).toHaveText(label);
    await expect(trigger).toBeFocused();
  }

  async openRolePermissionsFromRow(code: string, id: string) {
    await this.byTestId(`admin-role-type-permissions-btn-${code}`).click();
    const row = this.byTestId(`role-matrix-row-${id}`);
    await expect(row.getByRole("rowheader")).toBeFocused();
  }

  async expectRoleTypeDeletionBlocked(
    code: string,
    actors: string[] | "system",
  ): Promise<void> {
    await this.byTestId(`admin-role-type-delete-btn-${code}`).click();
    const modal = this.byTestId("admin-role-type-detail-modal");
    await expect(modal).toBeVisible();
    if (actors === "system") {
      await expect(modal).toContainText(
        /rôle système.*ne peut pas être supprimé/i,
      );
    } else {
      await expect(modal.getByRole("listitem")).toHaveCount(actors.length);
      for (const actor of actors) await expect(modal).toContainText(actor);
    }
    await expect(modal.getByTestId("delete-confirm-btn")).toHaveCount(0);
    await this.page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
  }

  async cancelRoleTypeDeletion(code: string): Promise<void> {
    await this.openRoleTypeDeletion(code);
    const modal = this.byTestId("admin-role-type-detail-modal");
    await modal.getByTestId("delete-cancel-btn").click();
    await expect(modal).toBeHidden();
    await expect(this.byTestId(`role-type-code-${code}`)).toBeVisible();
  }

  async openRoleTypeDeletion(code: string): Promise<void> {
    await this.byTestId(`admin-role-type-delete-btn-${code}`).click();
    const modal = this.byTestId("admin-role-type-detail-modal");
    const confirm = modal.getByTestId("delete-confirm-btn");
    await expect(confirm).toBeVisible();
    await expect(confirm).toBeEnabled();
  }

  async confirmRoleTypeDeletion(
    code: string,
    lateActor?: string,
  ): Promise<void> {
    const modal = this.byTestId("admin-role-type-detail-modal");
    const deleted = this.page.waitForResponse(
      (response) =>
        /\/role-types\/[^/]+$/.test(new URL(response.url()).pathname) &&
        response.request().method() === "DELETE",
    );
    await modal.getByTestId("delete-confirm-btn").click();
    if (lateActor) {
      expect((await deleted).status()).toBe(409);
      await expect(modal).toContainText(lateActor);
      await expect(modal.getByTestId("delete-confirm-btn")).toHaveCount(0);
      await this.page.keyboard.press("Escape");
      await expect(modal).toBeHidden();
      await expect(this.byTestId(`role-type-code-${code}`)).toBeVisible();
      return;
    }
    expect((await deleted).status()).toBe(204);
    await expect(modal).toBeHidden();
    // La ligne disparaît localement avant que le tableau soit rechargé et de nouveau interactif.
    await this.expectRoleTypesLoaded();
    await expect(this.byTestId(`role-type-code-${code}`)).toHaveCount(0);
  }
}
