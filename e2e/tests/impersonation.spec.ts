import { randomUUID } from "node:crypto";
import { test, expect } from "../fixtures/test";
import { DataFeature } from "../fixtures/datafeature";
import {
  AdminPage,
  ApplicationPage,
  HistoryPage,
  MetadataDetailPage,
  loginAs,
  switchTo,
} from "../pom";
import { captureStepScreenshot } from "../support/screenshots";

const ADMIN_EMAIL = "admin@example.com";
const USER_EMAIL = "user@example.com";

/**
 * Non-régression — Impersonation (#1764). Fonctionnalité **sensible** : un administrateur peut se
 * faire passer pour un autre utilisateur. On couvre le cycle UI (impersonner, bascule d'identité,
 * arrêt, persistance) ET les garde-fous serveur (réservé aux admins, pas de bot, pas de chaînage,
 * traçabilité en base).
 * Utilisateurs Keycloak : `admin` (ADMIN, `admin@example.com`) et `user` (READER, `user@example.com`),
 * mot de passe `pass`. Page admin : `/administration`.
 */
test.describe("Impersonation", () => {
  test.afterEach(async ({ page }, testInfo) => {
    await captureStepScreenshot(page, testInfo);
  });

  test("IMP-01 - un admin impersonne un utilisateur puis arrête", async ({
    page,
  }) => {
    await loginAs(page, "admin");
    const admin = new AdminPage(page);
    await admin.open();

    // Démarre l'impersonation : l'app se recharge sous l'identité de l'utilisateur cible.
    await admin.impersonateUser(USER_EMAIL);
    await admin.expectImpersonationBanner(USER_EMAIL);

    // Sous l'identité d'un lecteur, l'accès à l'administration est refusé : preuve que
    // l'identité (et les droits) ont bien basculé côté serveur.
    await admin.goToAdministration();
    await admin.expectAccessDenied();

    // Arrête l'impersonation : retour à l'identité administrateur.
    await admin.stopImpersonation();
    await admin.expectNotImpersonating();

    // L'admin retrouve l'accès au panneau d'administration.
    await admin.open();
    await admin.expectLoaded();
  });

  test("IMP-02 - un admin ne peut pas s'impersonner lui-même", async ({
    page,
  }) => {
    await loginAs(page, "admin");
    const admin = new AdminPage(page);
    await admin.open();

    // La ligne de l'administrateur connecté n'expose pas le bouton « Se connecter en tant que ».
    await admin.expectImpersonateUnavailable(ADMIN_EMAIL);
  });

  test("IMP-03 - l'impersonation survit à un rechargement", async ({
    page,
  }) => {
    await loginAs(page, "admin");
    const admin = new AdminPage(page);
    await admin.open();

    await admin.impersonateUser(USER_EMAIL);
    await admin.expectImpersonationBanner(USER_EMAIL);

    // Le bandeau reste affiché après un rechargement complet (état persisté).
    await admin.expectImpersonationPersistsAfterReload(USER_EMAIL);

    // Restauration : on arrête l'impersonation pour ne pas laisser d'état entre les tests.
    await admin.stopImpersonation();
    await admin.expectNotImpersonating();
  });

  test("IMP-04 - un non-admin ne peut pas impersonner (403)", async ({
    browser,
    data,
  }) => {
    const target = await data.getUser(USER_EMAIL);
    expect(
      target,
      "Utilisateur cible introuvable dans le jeu de données",
    ).toBeTruthy();

    // Session Lecteur dans un contexte séparé (pas d'interférence avec la session admin).
    const ctx = await browser.newContext();
    try {
      const userPage = await ctx.newPage();
      await loginAs(userPage, "user");
      const reader = await DataFeature.forPage(userPage);
      expect(await reader.impersonateStatus(target!.id)).toBe(403);
    } finally {
      await ctx.close();
    }
  });

  test("IMP-05 - la session d'impersonation est tracée en base (audit)", async ({
    page,
    data,
  }) => {
    await loginAs(page, "admin");
    const admin = new AdminPage(page);
    await admin.open();

    await admin.impersonateUser(USER_EMAIL);
    await admin.expectImpersonationBanner(USER_EMAIL);

    // À l'ouverture : une entrée d'audit existe, encore ouverte (endedAt null).
    const opened = await data.latestImpersonationLog(USER_EMAIL);
    expect(opened?.startedAt).toBeTruthy();
    expect(opened?.endedAt).toBeNull();

    await admin.stopImpersonation();
    await admin.expectNotImpersonating();

    // À l'arrêt : la même entrée est clôturée (endedAt renseigné).
    const closed = await data.latestImpersonationLog(USER_EMAIL);
    expect(closed?.endedAt).toBeTruthy();
  });

  test("IMP-06 - impossible d'impersonner un compte de service (400)", async ({
    data,
  }) => {
    // On réutilise un bot existant, sinon on en crée un via l'API token (nettoyé en finally).
    let botId = await data.findBotUserId();
    let createdTokenId: string | null = null;
    if (!botId) {
      createdTokenId = await data.createServiceToken(
        `e2e-imp-bot-${Date.now()}`,
      );
      botId = await data.findBotUserId();
    }
    expect(
      botId,
      "Impossible d'obtenir un compte de service (bot)",
    ).toBeTruthy();

    try {
      expect(await data.impersonateStatus(botId!)).toBe(400);
    } finally {
      if (createdTokenId) await data.revokeToken(createdTokenId);
    }
  });

  test("IMP-07 - pas d'impersonation en chaîne (403)", async ({ data }) => {
    const reader = await data.getUser(USER_EMAIL);
    const admin = await data.getUser(ADMIN_EMAIL);
    expect(!reader || !admin, "Comptes admin/lecteur introuvables").toBeFalsy();

    // Déjà en train d'impersonner le lecteur (header), tenter d'impersonner un autre compte :
    // l'identité effective (lecteur) n'a pas le droit d'administration → refus.
    expect(
      await data.impersonateStatus(admin!.id, {
        impersonateUserId: reader!.id,
      }),
    ).toBe(403);
  });

  test("IMP-09 - les modifications sous impersonation affichent l'admin réel (#2226)", async ({
    page,
    data,
  }) => {
    const target = "qa-target@example.com";
    const editorType = (await data.actorTypes())?.find(
      (type) => type.code === "QA_GROUP",
    );
    expect(editorType, "Type d'acteur QA avec AppWrite absent").toBeTruthy();

    const app = await data.createTestApplication(`E2E-IMP09-${randomUUID()}`);
    const admin = new AdminPage(page);
    const fiche = new ApplicationPage(page);
    const history = new HistoryPage(page);
    const detail = new MetadataDetailPage(page);

    async function checkEdit(description: string, author: string) {
      await fiche.open(app.id, "tab-infos");
      await fiche.editInfos({ description });
      await fiche.expectDescription(description);
      await fiche.expectLastModificationAuthor(author);
      await fiche.openTab("tab-modifications");
      const path = await fiche.latestModificationPathByAuthor(author);

      // L'historique global et le détail sont réservés à l'administrateur.
      await admin.stopImpersonationIfActive();
      await history.open();
      await history.openModificationByAuthor(path, author);
      await detail.expectAuthor(author);
      await detail.expectDescriptionContains(description);
    }

    try {
      const actor = await data.createActor(app.id, {
        actorTypeId: editorType!.id,
        email: target,
      });
      expect(
        actor,
        "Impossible de rattacher qa-target à la fiche",
      ).toBeTruthy();
      await admin.open();
      await admin.impersonateUser(target);
      await admin.expectImpersonationBanner(target);
      await checkEdit(
        "Description sous impersonation",
        `${target} (via ${ADMIN_EMAIL})`,
      );
      await checkEdit(
        "Description après arrêt de l’impersonation",
        ADMIN_EMAIL,
      );
    } finally {
      try {
        await admin.stopImpersonationIfActive();
      } finally {
        expect(await data.removeApplication(app.id)).toBe(true);
      }
    }
  });

  test("IMP-10 - les signalements créés sous impersonation affichent l'admin réel (#2061)", async ({
    page,
    data,
  }) => {
    const inScope = await data.getUser("qa-target@example.com");
    expect(
      inScope,
      "Fixture QA absente — `pnpm db:seed:qa` requis.",
    ).toBeTruthy();

    const ts = Date.now();
    const label = `E2E-IMP10-${ts}`;
    const appRef = await data.createTestApplication(label);

    try {
      await loginAs(page, "admin");
      const admin = new AdminPage(page);
      await admin.open();
      await admin.impersonateUser("qa-target@example.com");
      await admin.expectImpersonationBanner("qa-target@example.com");

      // Signalement soumis SOUS l'identité de qa-target.
      const fiche = new ApplicationPage(page);
      await fiche.open(appRef.id);
      await fiche.openTab("tab-reports");
      await fiche.expectReportsTabLoaded();
      await fiche.submitReportFromApp(`Signalement sous impersonation ${ts}`);

      // Le tableau attribue le signalement à la cible ET affiche l'admin réel.
      const table = page.getByTestId("reports-table");
      await expect(table).toContainText("qa-target@example.com");
      await expect(table).toContainText("(via admin@example.com)");

      await admin.stopImpersonation();
      await admin.expectNotImpersonating();
    } finally {
      await data.removeApplication(appRef.id).catch(() => {});
    }
  });

  test("IMP-11 - le journal des actions admin attribue les actions sous impersonation à l'admin réel (#2061)", async ({
    page,
    data,
  }) => {
    const inScope = await data.getUser("qa-target@example.com");
    expect(
      inScope,
      "Fixture QA absente — `pnpm db:seed:qa` requis.",
    ).toBeTruthy();

    const ts = Date.now();
    const label = `E2E-IMP11-${ts}`;
    const appRef = await data.createTestApplication(label);

    try {
      await loginAs(page, "admin");
      const admin = new AdminPage(page);
      await admin.open();
      await admin.impersonateUser("qa-target@example.com");
      await admin.expectImpersonationBanner("qa-target@example.com");

      // Action mutante SOUS l'identité de qa-target (soumission d'un signalement).
      const fiche = new ApplicationPage(page);
      await fiche.open(appRef.id);
      await fiche.openTab("tab-reports");
      await fiche.expectReportsTabLoaded();
      await fiche.submitReportFromApp(`Journal d'audit ${ts}`);

      await admin.stopImpersonation();
      await admin.expectNotImpersonating();

      // Le journal d'audit (réservé aux admins) attribue l'action à qa-target ET affiche l'admin réel.
      await admin.open();
      await admin.openActionLogsTab();
      await admin.searchActionLogs("qa-target@example.com");
      const table = page.getByTestId("admin-action-logs-table");
      await expect(table).toContainText("qa-target@example.com");
      await expect(table).toContainText("(via admin@example.com)");

      // Filtres structurés combinés (#2228) + modale de détail en lecture seule fermable au clavier.
      await admin.searchActionLogs("");
      await admin.filterActionLogs({
        method: "POST",
        userEmail: "qa-target@example.com",
        impersonatorEmail: "admin@example.com",
        impersonatedOnly: true,
      });
      await expect(table).toContainText("qa-target@example.com");
      await expect(table).toContainText("(via admin@example.com)");

      await expect(page.getByTestId("admin-action-logs-status")).toHaveText(
        /^\d+ actions? journalisées?\.$/,
      );
      const firstDetailBtn = table
        .getByTestId("admin-action-log-detail-btn")
        .first();
      await firstDetailBtn.click();
      const modal = page.getByTestId("admin-action-log-detail-modal");
      await expect(modal).toBeVisible();
      await expect(modal.getByTestId("action-log-detail-method")).toHaveText(
        "POST",
      );
      await expect(modal.getByTestId("action-log-detail-user")).toHaveText(
        "qa-target@example.com",
      );
      await expect(
        modal.getByTestId("action-log-detail-impersonator"),
      ).toHaveText("admin@example.com");

      await page.keyboard.press("Escape");
      await expect(modal).toBeHidden();
      await expect(firstDetailBtn).toBeFocused();
      await expect(
        page.getByTestId("admin-action-logs-user-email"),
      ).toHaveValue("qa-target@example.com");
    } finally {
      await data.removeApplication(appRef.id).catch(() => {});
    }
  });

  test("IMP-08 - un admin scopé ne peut impersonner que dans son périmètre (#2217)", async ({
    page,
    data,
  }) => {
    // Cibles du seed QA : `qa-target` (org TOTO/TUTU, dans le périmètre TOTO de
    // `scope-admin`) et `qa-outside` (org ABCD, hors périmètre — donc hors liste).
    const outside = await data.getUser("qa-outside@example.com");
    const inScope = await data.getUser("qa-target@example.com");
    expect(
      !outside || !inScope,
      "Fixture QA absente — `pnpm db:seed:qa` requis.",
    ).toBeFalsy();

    // `switchTo` (pas `loginAs`) : la fixture `data` a déjà connecté `page` en `admin`.
    await switchTo(page, "scope-admin");
    const admin = new AdminPage(page);
    await admin.open();

    // Hors périmètre : la cible n'est même plus listée. Depuis #2230/#2327 `findAll` filtre la
    // liste sur le périmètre du requêteur (minimisation), ce qui rend l'ancienne attente — « la
    // ligne est affichée, sans bouton d'impersonation » — obsolète : le bouton reste inatteignable,
    // par absence de la ligne. Le refus 403 côté API — endpoint ET header direct — est couvert par
    // backend/tests/impersonation.e2e-spec.ts, et le filtrage lui-même par
    // backend/tests/user-list-scope.e2e-spec.ts.
    await admin.expectUserAbsent("qa-outside@example.com");

    // Dans le périmètre : l'impersonation complète fonctionne.
    await admin.impersonateUser("qa-target@example.com");
    await admin.expectImpersonationBanner("qa-target@example.com");
    await admin.stopImpersonation();
    await admin.expectNotImpersonating();
  });
});
