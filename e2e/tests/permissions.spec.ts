import { skipIfOptionalDataMissing } from "../support/optional-data";
import { test as base } from "@playwright/test";
import { test, expect } from "../fixtures/test";
import type { DataFeature } from "../fixtures/datafeature";
import { ApiClient } from "../fixtures/api-client";
import {
  AdminPage,
  ApplicationPage,
  ChromePage,
  HistoryPage,
  MetadataDetailPage,
  UserProfilePage,
  loginAs,
} from "../pom";
import { captureStepScreenshot } from "../support/screenshots";

const USER_EMAIL = "user@example.com";
const ADMIN_WEAK_EMAIL = "admin-weak@example.com";
const strongAuthError = {
  statusCode: 403,
  code: "STRONG_AUTH_REQUIRED",
  correlationId: expect.stringMatching(/\S/),
  strongAuthRequired: true,
  message:
    "Strong authentication (agent card or two-factor authentication) is required to access the application.",
};

// Après migration, les premières lignes peuvent hériter des droits d’un rôle.
async function editableMatrixRow(data: DataFeature) {
  const group = (await data.actorTypes())?.find(
    (type) => type.code === "QA_GROUP",
  );
  if (!group)
    throw new Error("Type d’acteur QA_GROUP absent des données de test");
  const row = (await data.permsMatrix())?.find(
    (entry) => entry.actorTypeId === group.id,
  );
  if (!row)
    throw new Error("Ligne QA_GROUP absente de la matrice des permissions");
  return { snapshot: structuredClone(row), label: group.label };
}

/**
 * Non-régression — Permissions & rôles (protocole `qa/protocoles/permissions.md`).
 * PRM-01 et PRM-15..19 : login explicite sans datafeature (`user`, `admin-weak`, `user-federated`,
 * `admin`) ; PRM-14 provisionne le rôle via la datafeature puis ouvre un contexte séparé ; les
 * autres l'admin (datafeature) ; POM strict.
 */
test.describe("Permissions & rôles", () => {
  base.afterEach(async ({ page }, testInfo) => {
    await captureStepScreenshot(page, testInfo);
  });

  // PRM-01 — rôle Lecteur : pas de datafeature, login explicite en `user`.
  base(
    "PRM-01 - un non-admin ne peut pas accéder à l'administration",
    async ({ page }) => {
      await loginAs(page, "user");
      const admin = new AdminPage(page);
      await admin.goToAdministration();
      await admin.expectAccessDenied();
    },
  );

  test("PRM-02 - l'admin accède au panneau d'administration", async ({
    page,
  }) => {
    await loginAs(page, "admin");
    const admin = new AdminPage(page);
    await admin.open();
    await admin.expectLoaded();
  });

  test("PRM-06 - matrice de permissions par type d'acteur", async ({
    page,
  }) => {
    await loginAs(page, "admin");
    const admin = new AdminPage(page);
    await admin.open();
    await admin.openPermsMatrixTab();
    await admin.expectPermsMatrixEditable();
  });

  test("PRM-08 - droits contextuels via type d'acteur (my-perms)", async ({
    page,
    data,
  }) => {
    const app = await data.applicationWithMyPerms();
    skipIfOptionalDataMissing(
      !app,
      "Aucune application avec droits contextuels (my-perms) pour cet utilisateur",
    );

    const fiche = new ApplicationPage(page);
    await fiche.open(app!.id);
    await fiche.expectLoaded();
  });

  test("PRM-03 - liste et recherche des utilisateurs", async ({ page }) => {
    await loginAs(page, "admin");
    const admin = new AdminPage(page);
    await admin.open();
    await admin.expectUserRow(USER_EMAIL);
  });

  test("PRM-04 - édition du rôle d'un utilisateur", async ({ page, data }) => {
    const admin = new AdminPage(page);
    try {
      // Le flux édition (modal DSFR) peut subir un re-render transitoire sous charge :
      // on ré-ouvre + ré-enregistre jusqu'au succès plutôt que de flaker.
      await expect(async () => {
        await admin.open();
        await admin.openEditUser(USER_EMAIL);
        await admin.changeRoleAndSave();
      }).toPass({ timeout: 45000 });
    } finally {
      await data.resetUser(USER_EMAIL); // rétablit le Lecteur
    }
  });

  test("PRM-05 - permissions individuelles additionnelles", async ({
    page,
    data,
  }) => {
    const admin = new AdminPage(page);
    try {
      await expect(async () => {
        await admin.open();
        await admin.openEditUser(USER_EMAIL);
        await admin.toggleAdditionalPermissionAndSave();
      }).toPass({ timeout: 45000 });
    } finally {
      await data.resetUser(USER_EMAIL);
    }
  });

  test("PRM-07 - modifier et enregistrer la matrice de permissions", async ({
    page,
    data,
  }) => {
    const { snapshot } = await editableMatrixRow(data);
    try {
      const admin = new AdminPage(page);
      await admin.open();
      await admin.openPermsMatrixTab();
      await admin.editMatrixAndRestore(snapshot.actorTypeId);
    } finally {
      expect(await data.updatePermsMatrix([snapshot])).not.toBeNull();
    }
  });

  // PRM-09/10 utilisent un CONTEXTE navigateur séparé pour la session `user` : le provisioning se
  // fait avec l'admin (datafeature) sur la page principale, sans interférence du SSO Keycloak.
  test("PRM-09 - un Lecteur ne voit pas les actions d'écriture", async ({
    browser,
    data,
  }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();
    await data.resetUser(USER_EMAIL); // garantit le rôle Lecteur

    const ctx = await browser.newContext();
    try {
      const userPage = await ctx.newPage();
      await loginAs(userPage, "user");
      const fiche = new ApplicationPage(userPage);
      await fiche.open(app!.id, "tab-infos");
      await fiche.expectInfoEditDisabled();
    } finally {
      await ctx.close();
    }
  });

  // Le rôle Contributeur accorde AppWrite. Depuis #3260, AppWritePriority exige
  // une capacité individuelle explicite.
  test("PRM-10 - un Contributeur peut éditer une fiche", async ({
    browser,
    data,
  }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();

    const ctx = await browser.newContext();
    try {
      await data.setUserRole(USER_EMAIL, "CONTRIBUTOR");
      const userPage = await ctx.newPage();
      await loginAs(userPage, "user");
      const fiche = new ApplicationPage(userPage);
      // Les workers parallèles (PRM-04/05 sur un autre navigateur) peuvent appeler
      // resetUser au même moment → re-appliquer les permissions avant chaque tentative.
      await expect(async () => {
        await data.setUserRole(USER_EMAIL, "CONTRIBUTOR");
        await fiche.open(app!.id, "tab-infos");
        await fiche.expectInfoEditAvailable();
      }).toPass({ timeout: 45000 });
    } finally {
      await ctx.close();
      await data.resetUser(USER_EMAIL);
    }
  });

  test("PRM-11 - AppWritePriority dissociée de AppWrite", async ({
    browser,
    data,
  }) => {
    const app = await data.firstApplication();
    expect(app, "Aucune application dans le jeu de données").toBeTruthy();
    const ctx = await browser.newContext();
    try {
      await data.setUserAdditionalPermissions(USER_EMAIL, ["AppWritePriority"]);
      const userPage = await ctx.newPage();
      await loginAs(userPage, "user");
      const fiche = new ApplicationPage(userPage);
      await fiche.open(app!.id, "tab-infos");
      await fiche.openInfoEdit();
      await fiche.expectPriorityFieldEditable();
      await fiche.expectBaseFieldsReadonly();
    } finally {
      await ctx.close();
      await data.resetUser(USER_EMAIL);
    }
  });

  test("PRM-12 - modifier la matrice des droits génère une entrée dans l'historique", async ({
    page,
    data,
  }) => {
    const { snapshot, label } = await editableMatrixRow(data);
    try {
      await loginAs(page, "admin");
      const admin = new AdminPage(page);
      await admin.open();
      await admin.openPermsMatrixTab();
      const api = await ApiClient.fromPage(page);
      const matrixEntry = async () => {
        const log = await api.metadatas("pageSize=100&page=0");
        if (!log) throw new Error("Historique des modifications inaccessible");
        return log.results.find(
          ({ description }) =>
            description?.startsWith("Modification de la matrice des droits") &&
            description.includes(label),
        );
      };
      const previous = await matrixEntry();
      await admin.editMatrixAndSave(snapshot.actorTypeId);

      // Les autres parcours peuvent écrire dans l'historique entre la sauvegarde et la consultation.
      const current = await matrixEntry();
      if (!current || current.id === previous?.id)
        throw new Error("Nouvelle modification de la matrice introuvable");
      const history = new HistoryPage(page);
      await history.open();
      await history.openModificationByAuthor(
        `/metadatas/${current.id}`,
        "admin@example.com",
        "Modification de la matrice des droits",
      );

      const detail = new MetadataDetailPage(page);
      await detail.expectDetailLoaded();
      await detail.expectDescriptionContains(
        "Modification de la matrice des droits",
      );
      await detail.expectDescriptionContains("Type d'acteur");
      await detail.expectDescriptionContains(label);
    } finally {
      expect(await data.updatePermsMatrix([snapshot])).not.toBeNull();
    }
  });

  test("PRM-13 - la légende de la matrice des permissions est visible avant la table", async ({
    page,
  }) => {
    await loginAs(page, "admin");
    const admin = new AdminPage(page);
    await admin.open();
    await admin.openPermsMatrixTab();
    await admin.expectPermsMatrixLegendVisible();
  });

  // PRM-14..19 — niveau d'authentification (#1985). Ces tests requièrent le mode `enforce`
  // (imposé par docker-compose.ci.yml, à activer en local) : `admin-weak` porte un mode faible,
  // `user-federated` un fournisseur non listé, les autres un mode fort. Login explicite.
  // Le rôle ADMIN en base prouve que le refus dépend de l'authentification de la session.
  // La datafeature vérifie que ce rôle est conservé avant et après les accès refusés.
  test("PRM-14 - une session sans authentification forte ne peut consulter aucune donnée", async ({
    browser,
    baseURL,
    data,
  }) => {
    const ctx = await browser.newContext({ baseURL });
    try {
      const weakPage = await ctx.newPage();
      await loginAs(weakPage, "admin-weak"); // crée le compte s'il n'existe pas encore
      await data.setUserRole(ADMIN_WEAK_EMAIL, "ADMIN");
      expect((await data.getUser(ADMIN_WEAK_EMAIL))?.role).toBe("ADMIN");

      await weakPage.reload();
      const chrome = new ChromePage(weakPage);
      await chrome.expectStrongAuthRequired(/Authentification forte requise/);

      const api = await ApiClient.fromPage(weakPage);
      for (const path of ["/users/me", "/applications", "/notifications"]) {
        expect(await api.accessResponse(path)).toEqual({
          status: 403,
          body: {
            ...strongAuthError,
            authLevel: {
              level: "weak",
              downgraded: true,
              reason: "weak-method",
            },
          },
        });
      }

      const admin = new AdminPage(weakPage);
      await admin.goToAdministration();
      await expect(weakPage).toHaveURL(/\/administration$/);
      await chrome.expectStrongAuthRequired();
      await admin.expectNotLoaded();
      expect((await data.getUser(ADMIN_WEAK_EMAIL))?.role).toBe("ADMIN");
    } finally {
      await ctx.close();
    }
  });

  base(
    "PRM-15 - le profil et les jetons restent inaccessibles après rechargement",
    async ({ page }) => {
      await loginAs(page, "admin-weak");
      const chrome = new ChromePage(page);
      const profile = new UserProfilePage(page);
      await profile.goToProfile();
      await expect(page).toHaveURL(/\/profil$/);
      await chrome.expectStrongAuthRequired();
      await profile.expectNotLoaded();
      await page.reload();
      await chrome.expectStrongAuthRequired();
      await profile.expectNotLoaded();
    },
  );

  // PRM-16/19 — reconnexion forte en deux temps. Le compte `admin-weak` porte un mode statique :
  // chaque reconnexion reste faible, ce qui permet de jouer la bascule `prompt` → `logout`.
  base(
    "PRM-16 - une reconnexion restée faible propose la déconnexion complète",
    async ({ page }) => {
      await loginAs(page, "admin-weak");
      const chrome = new ChromePage(page);
      await chrome.expectStrongAuthRequired();
      await chrome.expectReauthButtonLabel("Se reconnecter");
      await chrome.clickReauth();
      await chrome.submitIdentityProviderLogin("admin-weak", "pass");
      await chrome.expectStrongAuthRequired(/n'a pas été reconnue comme forte/);
      await page.reload();
      await chrome.expectStrongAuthRequired(/n'a pas été reconnue comme forte/);
      await chrome.expectReauthButtonLabel(
        "Se déconnecter puis se reconnecter",
      );
    },
  );

  base(
    "PRM-19 - la reconnexion par déconnexion ferme la session SSO et relance la connexion",
    async ({ page }) => {
      await loginAs(page, "admin-weak");
      const chrome = new ChromePage(page);
      await chrome.clickReauth();
      await chrome.submitIdentityProviderLogin("admin-weak", "pass");
      await chrome.expectReauthButtonLabel(
        "Se déconnecter puis se reconnecter",
      );
      await chrome.clickReauthViaLogout();
      await chrome.submitIdentityProviderLogin("admin-weak", "pass");
      await chrome.expectStrongAuthRequired(
        /toujours sans authentification forte/,
      );
      await page.reload();
      await chrome.expectStrongAuthRequired(
        /toujours sans authentification forte/,
      );
      await chrome.expectWeakAuthBanner(/contactez le support/);
    },
  );

  base(
    "PRM-17 - une session forte accède au référentiel et à l'administration",
    async ({ page }) => {
      await loginAs(page, "admin");
      const chrome = new ChromePage(page);
      await chrome.expectAdminLink(); // preuve que /users/me est chargé
      await chrome.expectNoWeakAuthBanner();
      await chrome.expectProfileLink();
      const api = await ApiClient.fromPage(page);
      for (const path of ["/users/me", "/applications", "/notifications"]) {
        expect((await api.accessResponse(path)).status).toBe(200);
      }
      const admin = new AdminPage(page);
      await admin.open();
      await admin.expectLoaded();
    },
  );

  base(
    "PRM-18 - un mode absent avec un fournisseur non listé conserve la reconnexion",
    async ({ page }) => {
      await loginAs(page, "user-federated");
      const chrome = new ChromePage(page);
      await chrome.expectStrongAuthRequired(/non transmis par le fournisseur/);
      await chrome.expectReauthButtonLabel("Se reconnecter");
      const api = await ApiClient.fromPage(page);
      expect(await api.accessResponse("/users/me")).toEqual({
        status: 403,
        body: {
          ...strongAuthError,
          authLevel: {
            level: "unknown",
            downgraded: true,
            reason: "untrusted-idp",
          },
        },
      });
    },
  );
});
