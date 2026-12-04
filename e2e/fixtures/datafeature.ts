import { type Page } from "@playwright/test";
import { ApiClient, type PermsMatrixEntry } from "./api-client";
import { dbQuery } from "../support/db";

export interface AppRef {
  id: string;
  label: string;
}

/**
 * Datafeature — résout via l'API les données réelles dont un protocole a besoin (lecture seule).
 * Chaque résolveur renvoie `null` si la donnée n'existe pas dans le jeu courant. Le test appelant
 * doit l'asserter pour les fixtures attendues ; seules les données réellement variables peuvent
 * utiliser `skipIfOptionalDataMissing`, avec une raison visible dans le rapport CI.
 */
export class DataFeature {
  constructor(private readonly api: ApiClient) {}

  /** Construit une datafeature depuis une page déjà authentifiée (rôle quelconque). */
  static async forPage(page: Page): Promise<DataFeature> {
    return new DataFeature(await ApiClient.fromPage(page));
  }

  /** Première application du catalogue. */
  async firstApplication(): Promise<AppRef | null> {
    const page = await this.api.applications("pageSize=1&page=0");
    return page?.results?.[0] ?? null;
  }

  /** Application dont le libellé correspond exactement (fixtures QA seedées). */
  async applicationByLabel(label: string): Promise<AppRef | null> {
    const page = await this.api.applications(
      `search=${encodeURIComponent(label)}&pageSize=20&page=0`,
    );
    return page?.results?.find((a) => a.label === label) ?? null;
  }

  /**
   * Une application dont le libellé contient une ponctuation **interne** (entre deux
   * caractères alphanumériques, sans espace) — ex. « O'Kon », « QA-GROUP-CHILD ».
   * Sert à vérifier qu'un tel nom reste trouvable en le tapant en entier dans la
   * recherche du header : non-régression du bug de tokenisation (la ponctuation doit
   * être découpée, pas supprimée-collée en un lexème absent de l'index). `null` si le
   * jeu courant n'en contient aucune.
   */
  async applicationWithPunctuationInLabel(): Promise<AppRef | null> {
    const internalPunct = /[\p{L}\p{N}][^\p{L}\p{N}\s][\p{L}\p{N}]/u;
    const pageSize = 100; // plafond API ; on pagine car les noms ponctués (O…, Q…) sont plus loin.
    for (let page = 0; page < 30; page++) {
      const res = await this.api.applications(
        `pageSize=${pageSize}&page=${page}`,
      );
      const results = res?.results ?? [];
      const match = results.find((a) => internalPunct.test(a.label));
      if (match) return match;
      if (results.length < pageSize) break; // dernière page atteinte
    }
    return null;
  }

  /**
   * Une application possédant une évaluation de dette technique, afin que la carte « Dette
   * technique » (et son libellé « Maîtrise des coûts ») soit rendue sur l'onglet Informations
   * générales (FIC-15, ticket #1900). Sème l'évaluation « create-if-absent » sur la première
   * application si elle n'en a pas. Renvoie `null` si aucune application n'existe.
   */
  async applicationWithTechnicalDebt(): Promise<AppRef | null> {
    const app = await this.firstApplication();
    if (!app) return null;
    const existing = await this.api.applicationTechnicalDebtInfo(app.id);
    if (existing?.results?.length) return app;
    const created = await this.api.createTechnicalDebtInfo(app.id, {
      technicalMaturity: 3,
      businessMaturity: 3,
      costContainment: 3,
    });
    return created ? app : null;
  }

  /**
   * Sème une évaluation de dette technique dont la maîtrise des coûts est **non notée**
   * (`costContainment` omis → `null`) sur la première application, et la renvoie. Sert à vérifier
   * que la carte affiche « Non notée » pour un axe sans score (FIC-16, ticket #1900). Comme les
   * évaluations sont historisées, la plus récente — celle-ci — pilote l'affichage.
   */
  async seedTechnicalDebtWithoutCost(): Promise<AppRef | null> {
    const app = await this.firstApplication();
    if (!app) return null;
    const created = await this.api.createTechnicalDebtInfo(app.id, {
      technicalMaturity: 3,
      businessMaturity: 3,
    });
    return created ? app : null;
  }

  /** Une application possédant au moins une relation inter-applications. */
  async applicationWithRelations(probe = 15): Promise<AppRef | null> {
    const list = await this.api.applications(`pageSize=${probe}&page=0`);
    for (const app of list?.results ?? []) {
      const detail = await this.api.application(app.id);
      if (detail && hasNonEmptyRelations(detail)) return app;
    }
    return null;
  }

  /** Une application sur laquelle l'utilisateur courant a des droits contextuels (`my-perms`). */
  async applicationWithMyPerms(probe = 15): Promise<AppRef | null> {
    const list = await this.api.applications(`pageSize=${probe}&page=0`);
    for (const app of list?.results ?? []) {
      const perms = await this.api.myPerms(app.id);
      if (perms && perms.length > 0) return app;
    }
    return null;
  }

  /** Un signalement existant. */
  async anyReport(): Promise<{ id: string } | null> {
    const page = await this.api.reports("pageSize=1&page=0");
    return page?.results?.[0] ?? null;
  }

  /** Une entrée de l'historique global des modifications (metadata), ou `null` si le journal est vide. */
  async anyMetadata(): Promise<{ id: string } | null> {
    const page = await this.api.metadatas("pageSize=1&page=0");
    return page?.results?.[0] ?? null;
  }

  // --- Historique des modifications (HIS-12) ---
  //
  // Le journal des `Metadata` est **généré automatiquement** par le backend en réaction à des
  // actions (création/modification d'application, etc.) : il n'y a pas de droit d'écriture dédié
  // (cf. `permissions.prisma` : « MetadataRead // Voir l'historique des metadonnees. Pas de write :
  // donnees generees automatiquement »), donc aucun `POST /metadatas`. On ne peut donc pas semer une
  // entrée directement ; en revanche on peut **provoquer** sa création en écrivant sur une ressource
  // qu'elle documente (`applications.service.ts` → `MetadatasService.createMetadata`) :
  //   - `POST /applications` déclenche une entrée `action=add` dont la description tient sur une
  //     seule ligne (titre seul, pas de diff de champs) → profil "mono-ligne" (HIS-12 cas 1).
  //   - `PATCH /applications/{id}` (avec un champ suivi réellement modifié, ex. `label`) déclenche
  //     une entrée `action=update` dont la description tient sur 3 lignes (titre + « Ancienne(s)
  //     valeur(s) » + « Nouvelle(s) valeur(s) ») → profil "multi-ligne" (HIS-12 cas 2).
  // Stratégie retenue : lecture API pure d'abord (`findMonoLineMetadata`/`findMultiLineMetadata`,
  // pattern `anyMetadata`) ; si le jeu courant ne contient aucune entrée du profil recherché parmi
  // les plus récentes, on sème "create-if-absent" via une application de test jetable
  // (`ensureMonoLineMetadata`/`ensureMultiLineMetadata`), nettoyée par l'appelant (`removeApplication`
  // en `finally`) — la suppression cascade sur ses `Metadata` (`onDelete: Cascade` côté schéma).

  /**
   * Une entrée existante de l'historique dont la description est mono-ligne (pas de `\n`), parmi
   * les `probe` plus récentes, ou `null` si aucune ne correspond.
   */
  async findMonoLineMetadata(probe = 50): Promise<{ id: string } | null> {
    const list = await this.api.metadatas(
      `pageSize=${probe}&page=0&sortBy=createdAt&order=desc`,
    );
    return (
      list?.results?.find(
        (m) => (m.description ?? "").split("\n").length === 1,
      ) ?? null
    );
  }

  /**
   * Une entrée existante de l'historique dont la description est multi-ligne (≥ 2 lignes), parmi
   * les `probe` plus récentes, ou `null` si aucune ne correspond.
   */
  async findMultiLineMetadata(probe = 50): Promise<{ id: string } | null> {
    const list = await this.api.metadatas(
      `pageSize=${probe}&page=0&sortBy=createdAt&order=desc`,
    );
    return (
      list?.results?.find(
        (m) => (m.description ?? "").split("\n").length > 1,
      ) ?? null
    );
  }

  /**
   * Garantit une entrée d'historique à description mono-ligne (HIS-12 cas 1 : le bloc
   * `description-details` ne doit PAS apparaître). Lit d'abord le jeu courant ; à défaut, sème une
   * application de test (`POST /applications`, `action=add` → description mono-ligne garantie) et
   * renvoie l'id de la metadata créée. `seededAppId` est non nul uniquement si une application a été
   * créée pour l'occasion : l'appelant doit alors la supprimer (`removeApplication`) en `finally`.
   */
  async ensureMonoLineMetadata(): Promise<{
    metadataId: string;
    seededAppId: string | null;
  } | null> {
    const existing = await this.findMonoLineMetadata();
    if (existing) return { metadataId: existing.id, seededAppId: null };

    const label = `E2E-HIS12-mono-${Date.now()}`;
    const app = await this.createTestApplication(label);
    const list = await this.api.applicationMetadatas(
      app.id,
      "pageSize=5&page=0&sortBy=createdAt&order=desc",
    );
    const entry = list?.results?.find(
      (m) => (m.description ?? "").split("\n").length === 1,
    );
    if (!entry) {
      await this.removeApplication(app.id);
      return null;
    }
    return { metadataId: entry.id, seededAppId: app.id };
  }

  /**
   * Garantit une entrée d'historique à description multi-ligne (HIS-12 cas 2 : le bloc
   * `description-details` doit apparaître avec au moins une `.detail-line`). Lit d'abord le jeu
   * courant ; à défaut, sème une application de test puis modifie son libellé (`PATCH
   * /applications/{id}`, `action=update` avec un champ réellement changé → description sur 3 lignes
   * garantie) et renvoie l'id de la metadata créée. `seededAppId` est non nul uniquement si une
   * application a été créée pour l'occasion : l'appelant doit alors la supprimer
   * (`removeApplication`) en `finally`.
   */
  async ensureMultiLineMetadata(): Promise<{
    metadataId: string;
    seededAppId: string | null;
  } | null> {
    const existing = await this.findMultiLineMetadata();
    if (existing) return { metadataId: existing.id, seededAppId: null };

    const label = `E2E-HIS12-multi-${Date.now()}`;
    const app = await this.createTestApplication(label);
    await this.modifyApplication(app.id, { label: `${label}-modifiee` });
    const list = await this.api.applicationMetadatas(
      app.id,
      "pageSize=5&page=0&sortBy=createdAt&order=desc",
    );
    const entry = list?.results?.find(
      (m) => (m.description ?? "").split("\n").length > 1,
    );
    if (!entry) {
      await this.removeApplication(app.id);
      return null;
    }
    return { metadataId: entry.id, seededAppId: app.id };
  }

  /** Une direction de métier (business division) du référentiel, ou `null` si aucune. */
  async firstBusinessDivision(): Promise<{ id: string; label: string } | null> {
    const page = await this.api.businessDivisions("pageSize=5&page=0");
    return page?.results?.[0] ?? null;
  }

  /** Un tag du référentiel, ou `null` si aucun. */
  async firstTag(): Promise<{ id: string; name: string } | null> {
    const page = await this.api.tags("pageSize=5&page=0");
    return page?.results?.[0] ?? null;
  }

  /**
   * Une application possédant ≥ 1 tag, avec la valeur du premier, pour vérifier que le clic sur un
   * tag dans l'onglet « Informations générales » navigue vers `/recherche-application?tag=<valeur>`
   * (FIC-21). Lecture API d'abord (`probe` premières applications, détail par détail comme
   * `applicationWithRelations`) ; à défaut, sème « create-if-absent » sur la première application.
   *
   * Le `PATCH /applications/{id}` fait un `set:` complet sur la relation tags côté backend
   * (`TagsService.findByNames`, voir `application.service.ts:131-133`) : on **ajoute** donc le tag
   * au tableau des tags existants de l'application plutôt que de le remplacer, pour ne pas effacer
   * silencieusement les tags déjà posés par d'autres tests/campagnes partagées. `TagsService
   * .findByNames` ne crée aucun tag à la volée : le nom doit exister au préalable (`firstTag`, sinon
   * `createTag`).
   *
   * Les tags créés pour ce test ne sont pas nettoyés — cohérent avec les autres résolveurs
   * create-if-absent de ce fichier (ex. `applicationWithTechnicalDebt`) : un tag est une donnée
   * référentielle réutilisable, pas un état à restaurer.
   */
  async applicationWithTags(
    probe = 15,
  ): Promise<{ app: AppRef; tagValue: string } | null> {
    const list = await this.api.applications(`pageSize=${probe}&page=0`);
    for (const app of list?.results ?? []) {
      const detail = await this.api.application(app.id);
      const tags = detail?.tags;
      if (
        Array.isArray(tags) &&
        tags.length > 0 &&
        typeof tags[0] === "string"
      ) {
        return { app, tagValue: tags[0] };
      }
    }

    const target = list?.results?.[0];
    if (!target) return null;

    let tag = await this.firstTag();
    if (!tag) {
      tag = await this.createTag(`E2E-FIC21-${Date.now()}`);
    }
    if (!tag) return null;

    const detail = await this.api.application(target.id);
    const currentTags = Array.isArray(detail?.tags)
      ? (detail.tags as unknown[]).filter(
          (t): t is string => typeof t === "string",
        )
      : [];
    const nextTags = currentTags.includes(tag.name)
      ? currentTags
      : [...currentTags, tag.name];

    const updated = await this.modifyApplication(target.id, {
      tags: nextTags,
    });
    if (!updated) return null;

    return { app: target, tagValue: tag.name };
  }

  /** Une application possédant ≥ 1 donnée (data-catalog) + l'id de sa 1ʳᵉ donnée, ou `null`. */
  async applicationWithData(
    probe = 15,
  ): Promise<{ appId: string; dataId: string } | null> {
    const list = await this.api.applications(`pageSize=${probe}&page=0`);
    for (const app of list?.results ?? []) {
      const data = await this.api.applicationData(app.id);
      const first = data?.results?.[0];
      if (first) return { appId: app.id, dataId: first.id };
    }
    return null;
  }

  /** Profil de l'utilisateur connecté. */
  currentUser() {
    return this.api.me();
  }

  // --- Campagnes dette IT / millésimes (TIM-05/06) ---

  /** Millésimes des campagnes dette IT actives, triés du plus récent au plus ancien. */
  async availableCampaignYears(): Promise<number[]> {
    const list = await this.api.mditCampaigns();
    return (list?.results ?? [])
      .map((c) => c.year)
      .slice()
      .sort((a, b) => b - a);
  }

  /**
   * Garantit l'existence d'au moins deux campagnes dette IT afin de pouvoir tester
   * le sélecteur. Crée une campagne précédente (jamais future, pour ne pas altérer
   * la campagne la plus récente présentée par défaut) via l'API admin si besoin.
   * Renvoie les deux millésimes les plus récents `[latest, previous]`, ou `null`.
   */
  async ensureTwoCampaigns(): Promise<[number, number] | null> {
    const existing = await this.availableCampaignYears();
    if (existing.length >= 2) return [existing[0], existing[1]];

    const latest = existing[0] ?? new Date().getFullYear();
    if (existing.length === 0) {
      await this.api.createMditCampaign({ year: latest });
    }
    await this.api.createMditCampaign({ year: latest - 1 });

    const refreshed = await this.availableCampaignYears();
    return refreshed.length >= 2 ? [refreshed[0], refreshed[1]] : null;
  }

  /** Supprime la campagne d'un millésime si elle existe (idempotence des tests admin). */
  removeCampaignYear(year: number): Promise<void> {
    return this.api.deleteMditCampaignByYear(year);
  }

  /** Supprime la direction métier d'un libellé si elle existe (idempotence des tests admin). */
  removeBusinessDivisionLabel(label: string): Promise<void> {
    return this.api.deleteBusinessDivisionByLabel(label);
  }

  // --- Provisioning pour les tests de permissions (effectué avec le token admin) ---

  /** Récupère un utilisateur (admin) par email. */
  getUser(email: string) {
    return this.api.userByEmail(email);
  }

  /**
   * Affecte un rôle à un utilisateur (permissions additionnelles préservées).
   * Le DTO du PATCH exige `additionalPermissions` : l'omettre fait un 400 silencieux
   * (le rôle n'était alors jamais modifié).
   */
  async setUserRole(email: string, role: string): Promise<void> {
    const user = await this.api.userByEmail(email);
    if (!user) throw new Error(`Utilisateur introuvable: ${email}`);
    const updated = await this.api.setUser(user.id, {
      role,
      additionalPermissions: user.additionalPermissions ?? [],
    });
    if (!updated) throw new Error(`Changement de rôle refusé pour ${email}`);
  }

  /** Affecte des permissions additionnelles (et force le rôle READER pour isoler l'effet). */
  async setUserAdditionalPermissions(
    email: string,
    permissions: string[],
  ): Promise<void> {
    const user = await this.api.userByEmail(email);
    if (!user) throw new Error(`Utilisateur introuvable: ${email}`);
    await this.api.setUser(user.id, {
      role: "READER",
      additionalPermissions: permissions,
    });
  }

  /** Comme `setUserAdditionalPermissions` avec diagnostic HTTP complet. */
  async setUserAdditionalPermissionsVerbose(
    email: string,
    permissions: string[],
  ): Promise<{ ok: boolean; status: number; body: string }> {
    const user = await this.api.userByEmail(email);
    if (!user) throw new Error(`Utilisateur introuvable: ${email}`);
    return this.api.setUserVerbose(user.id, {
      role: "READER",
      additionalPermissions: permissions,
    });
  }

  /** Rétablit un utilisateur à l'état Lecteur sans permission additionnelle. */
  async resetUser(email: string): Promise<void> {
    const user = await this.api.userByEmail(email);
    if (!user) return;
    await this.api.setUser(user.id, {
      role: "READER",
      additionalPermissions: [],
    });
  }

  /**
   * Remplace les permissions additionnelles d'un utilisateur SANS toucher à son rôle (#2608 :
   * `QualityCampaignManage`/`MditCampaignManage` ne sont plus accordées par défaut, y compris à
   * un ADMIN — il faut les déléguer explicitement en couche 2, cf. `setUserAdditionalPermissions`
   * qui force au contraire le rôle à READER pour isoler l'effet des tests de permission).
   */
  async setUserAdditionalPermissionsKeepRole(
    email: string,
    permissions: string[],
  ): Promise<void> {
    const user = await this.api.userByEmail(email);
    if (!user) throw new Error(`Utilisateur introuvable: ${email}`);
    await this.api.setUser(user.id, {
      role: user.role,
      additionalPermissions: permissions,
    });
  }

  // --- Impersonation (#1764) ---

  /** Tente de démarrer une impersonation et renvoie le code HTTP (autorisations). */
  impersonateStatus(
    targetId: string,
    opts: { impersonateUserId?: string } = {},
  ): Promise<number> {
    return this.api.impersonateStatus(targetId, opts);
  }

  /** Id d'un compte de service (bot) du jeu de données, ou `null` si aucun. */
  async findBotUserId(): Promise<string | null> {
    const rows = await dbQuery<{ id: string }>(
      `SELECT id FROM "User" WHERE type = 'bot' LIMIT 1`,
    );
    return rows[0]?.id ?? null;
  }

  /** Crée un token de service (donc un compte `bot`) ; renvoie l'id du token, ou `null`. */
  async createServiceToken(name: string): Promise<string | null> {
    const expiresAt = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000,
    ).toISOString();
    const token = await this.api.createServiceToken({
      name,
      description:
        "Compte de service éphémère pour la non-régression impersonation",
      expiresAt,
      role: "VISITOR",
    });
    return token?.id ?? null;
  }

  /** Révoque un token de service (nettoyage). */
  revokeToken(id: string): Promise<boolean> {
    return this.api.deleteToken(id);
  }

  /** Dernière entrée d'audit d'impersonation visant la cible `email`, ou `null`. */
  async latestImpersonationLog(
    email: string,
  ): Promise<{ startedAt: string; endedAt: string | null } | null> {
    const rows = await dbQuery<{ startedAt: string; endedAt: string | null }>(
      `SELECT l."startedAt", l."endedAt"
         FROM "ImpersonationLog" l
         JOIN "User" u ON u.id = l."targetId"
        WHERE u.email = $1
        ORDER BY l."startedAt" DESC
        LIMIT 1`,
      [email],
    );
    return rows[0] ?? null;
  }

  // --- Abonnements & digest (SIG-10), avec le token de l'utilisateur courant ---
  enableEmailNotifications() {
    return this.api.setEmailNotifications(true);
  }

  subscribe(appId: string) {
    return this.api.subscribe(appId);
  }

  unsubscribe(appId: string) {
    return this.api.unsubscribe(appId);
  }

  modifyApplication(appId: string, body: Record<string, unknown>) {
    return this.api.updateApplication(appId, body);
  }

  triggerDigest(day: "today" | "yesterday" = "today") {
    return this.api.triggerDigest(day);
  }

  // --- Conformités (provisioning déterministe pour CMP-*, avec le token admin) ---

  /** Conformité courante d'une application. */
  getCompliance(appId: string) {
    return this.api.compliance(appId);
  }

  /**
   * Fixe une URL cible et un score éco-index connus, directement en base.
   * `eco_index_score` n'est pas inscriptible via l'API (posé uniquement par un scan HTTP réel) → on
   * établit l'état de départ par SQL.
   */
  async setEcoIndex(appId: string, url: string, score: number): Promise<void> {
    await dbQuery(
      `UPDATE "Compliance"
         SET eco_index_target_url = $1,
             eco_index_score = $2,
             eco_index_last_calculated_at = NOW()
       WHERE "applicationId" = $3`,
      [url, score, appId],
    );
  }

  /** Affecte un statut d'homologation. */
  async setHomologationStatus(appId: string, status: string): Promise<void> {
    await this.api.setCompliance(appId, { homologation_status: status });
  }

  // --- CRUD resolvers (CRU-* tests) ---

  async createTestApplication(label: string): Promise<AppRef> {
    const created = await this.api.createApplication({
      label,
      shortName: label,
      description: `Auto-created by e2e test: ${label}`,
      tags: [],
      // `status` est requis par l'API (le service crée un ApplicationStatus initial :
      // `createApplicationDto.status.status`). L'omettre provoque un 500.
      status: {
        status: "under_construction",
        statusDate: new Date().toISOString(),
      },
    });
    if (!created)
      throw new Error(`Création d'application impossible : ${label}`);
    return created;
  }

  removeApplication(id: string): Promise<boolean> {
    return this.api.deleteApplication(id);
  }

  createTechnology(appId: string, technology: string, product: string) {
    return this.api.createTechnology(appId, technology, product);
  }

  /**
   * Une application ayant au moins un acteur.
   * On interroge d'abord `/actors` (liste globale paginée) pour remonter directement une
   * application concernée : sonder les `probe` premières applications ne suffit pas — sur une base
   * réaliste seules ~14 % en ont, et les premières de la liste n'en ont aucune, ce qui faisait
   * sauter CRU-01 et FIC-17 sous un motif faux (« aucune application avec acteur »).
   * La sonde reste en repli si l'endpoint admin n'est pas accessible.
   */
  async applicationWithActors(probe = 15): Promise<AppRef | null> {
    const anyActor = await this.api.anyActor();
    const appId = anyActor?.results?.[0]?.applicationId;
    if (appId) {
      const app = await this.api.application(appId);
      const label = app?.label;
      if (typeof label === "string") return { id: appId, label };
    }

    const list = await this.api.applications(`pageSize=${probe}&page=0`);
    for (const app of list?.results ?? []) {
      const actors = await this.api.actors(app.id);
      if ((actors?.results?.length ?? 0) > 0) return app;
    }
    return null;
  }

  /** Les types d'acteur, aplatis : l'endpoint est paginé, les tests attendent un tableau. */
  async actorTypes() {
    const page = await this.api.actorTypes();
    return page?.results ?? null;
  }

  async actors(appId: string) {
    const page = await this.api.actors(appId);
    return page?.results ?? null;
  }

  /**
   * `isGroup` est OBLIGATOIRE côté `CreateActorDto` (booléen, sans `@IsOptional`) : l'omettre vaut
   * un `400 « isGroup must be a boolean value »` que `post()` transforme en `null` silencieux —
   * c'est ce qui faisait échouer CRU-02 vingt secondes plus tard, sur une ligne de tableau absente.
   * On fournit donc `false` par défaut, que le body peut toujours surcharger.
   */
  createActor(appId: string, body: Record<string, unknown>) {
    return this.api.createActor(appId, { isGroup: false, ...body });
  }

  deleteActor(appId: string, actorId: string) {
    return this.api.deleteActor(appId, actorId);
  }

  createStatus(appId: string, body: Record<string, unknown>) {
    return this.api.createStatus(appId, body);
  }

  deleteStatus(appId: string, statusId: string) {
    return this.api.deleteStatus(appId, statusId);
  }

  statuses(appId: string) {
    return this.api.statuses(appId);
  }

  createRelation(appId: string, body: Record<string, unknown>) {
    return this.api.createRelation(appId, body);
  }

  deleteRelation(appId: string, relationId: string) {
    return this.api.deleteRelation(appId, relationId);
  }

  relations(appId: string) {
    return this.api.relations(appId);
  }

  async correlationSuggestions(sourceId: string, targetId: string) {
    const response = await this.api.correlationSuggestions();
    if (!response)
      throw new Error("Impossible de lire les suggestions de corrélation");
    return response.results.filter(
      (suggestion) =>
        suggestion.applicationSourceId === sourceId &&
        suggestion.applicationTargetId === targetId,
    );
  }

  relationGraph(appId: string) {
    return this.api.relationGraph(appId);
  }

  createLink(appId: string, body: Record<string, unknown>) {
    return this.api.createLink(appId, body);
  }

  deleteLink(appId: string, linkId: string) {
    return this.api.deleteLink(appId, linkId);
  }

  links(appId: string) {
    return this.api.links(appId);
  }

  createHosting(appId: string, body: Record<string, unknown>) {
    return this.api.createHosting(appId, body);
  }

  deleteHosting(appId: string, hostingId: string) {
    return this.api.deleteHosting(appId, hostingId);
  }

  hostings(appId: string) {
    return this.api.hostings(appId);
  }

  createAppLabel(appId: string, body: Record<string, unknown>) {
    return this.api.createLabel(appId, body);
  }

  deleteAppLabel(appId: string, labelId: string) {
    return this.api.deleteLabel(appId, labelId);
  }

  appLabels(appId: string) {
    return this.api.labels(appId);
  }

  createRgaa(appId: string, body: Record<string, unknown>) {
    return this.api.createRgaa(appId, body);
  }

  deleteRgaa(appId: string, rgaaId: string) {
    return this.api.deleteRgaa(appId, rgaaId);
  }

  rgaaCompliances(appId: string) {
    return this.api.rgaaCompliances(appId);
  }

  applicationDetail(id: string): Promise<Record<string, unknown> | null> {
    return this.api.application(id);
  }

  async applicationActors(appId: string) {
    const page = await this.api.actors(appId);
    return page?.results ?? null;
  }

  // --- Admin CRUD resolvers (ADM-* tests) ---

  createOrganization(path: string, sigle?: string) {
    return this.api.createOrganization({ path, sigle });
  }

  deleteOrganization(id: string) {
    return this.api.deleteOrganization(id);
  }

  createTag(name: string) {
    return this.api.createTag({ name });
  }

  deleteTag(id: string) {
    return this.api.deleteTag(id);
  }

  createLabelSource(source: string) {
    return this.api.createLabelSource({ source });
  }

  deleteLabelSource(id: string) {
    return this.api.deleteLabelSource(id);
  }

  /**
   * `GET /organizations` répond `{ results, total }` : lire `.results` et non le corps comme un
   * tableau — le `.length` sur l'objet valait `undefined`, la liste passait pour vide et CRU-08,
   * CRU-09 et CRU-16 sautaient sous un motif faux (« aucune organisation dans le jeu de données »).
   */
  /** Une organisation quelconque (id + chemin) — pour créer des fixtures qui en exigent une. */
  async anyOrganization(): Promise<{ id: string; path: string } | null> {
    for (const query of ["a", "direction"]) {
      const page = await this.api.organizations(query);
      const first = page?.results?.[0];
      if (first) return { id: first.id, path: first.path };
    }
    return null;
  }

  async anyOrganizationPath(): Promise<string | null> {
    for (const query of ["a", "direction"]) {
      const page = await this.api.organizations(query);
      const first = page?.results?.[0];
      if (first) return first.path;
    }
    return null;
  }

  async twoApplications(): Promise<[AppRef, AppRef] | null> {
    const list = await this.api.applications("pageSize=2&page=0");
    if (!list?.results || list.results.length < 2) return null;
    return [list.results[0], list.results[1]];
  }

  // --- Catalogue de données applicatives (DAT-*) ---
  //
  // Fonctionnalité CRUD encore non commitée côté backend/frontend au moment de l'écriture de ces
  // résolveurs : `POST /data-catalog/descriptions` crée une `DataDescription` (référentielle,
  // réutilisable — pas de rattachement à une application) ; `POST
  // /data-catalog/applications/{applicationId}` rattache une description existante à une
  // application (crée une ligne `DataApplication`). `applicationWithData()` lit déjà la 1ʳᵉ donnée
  // trouvée dans le jeu courant pour les cas de lecture ; les résolveurs ci-dessous sèment
  // « create-if-absent » une donnée **jetable et dédiée** pour les cas qui la modifient ou la
  // suppriment, afin de ne pas interférer avec les cas qui lisent la liste partagée.

  /** Crée une data description du catalogue (`POST /data-catalog/descriptions`). */
  async createDataDescription({
    name,
    familyIds,
    applicationSourceIds,
    tagIds,
  }: {
    name: string;
    familyIds?: string[];
    applicationSourceIds?: string[];
    tagIds?: string[];
  }): Promise<{ id: string; name: string }> {
    const created = await this.api.createDataDescription({
      name,
      ...(familyIds?.length ? { familyIds } : {}),
      ...(applicationSourceIds?.length ? { applicationSourceIds } : {}),
      ...(tagIds?.length ? { tagIds } : {}),
    });
    if (!created)
      throw new Error(`Création de data description impossible : ${name}`);
    return created;
  }

  /** Première famille métier du référentiel (picker de familles, DAT-13/DAT-14). */
  async firstDataFamily(): Promise<{ id: string; path: string } | null> {
    const page = await this.api.dataFamilies("pageSize=1&page=0");
    return page?.results?.[0] ?? null;
  }

  /** Supprime une data description (nettoyage, ex. `provisionUnattachedDataDescription`). */
  deleteDataDescription(id: string): Promise<boolean> {
    return this.api.deleteDataDescription(id);
  }

  /**
   * Rattache une data description existante à une application
   * (`POST /data-catalog/applications/{applicationId}`). Renvoie l'objet `DataApplication` créé.
   */
  async attachDataToApplication(
    applicationId: string,
    dataDescriptionId: string,
    body: Record<string, unknown> = {},
  ): Promise<{ id: string }> {
    const created = await this.api.attachDataToApplication(applicationId, {
      dataDescriptionId,
      ...body,
    });
    if (!created)
      throw new Error(
        `Rattachement de la donnée ${dataDescriptionId} à l'application ${applicationId} impossible`,
      );
    return created;
  }

  /** Détache une donnée applicative (nettoyage, ex. `provisionAttachedData`). */
  detachDataFromApplication(
    applicationId: string,
    dataApplicationId: string,
  ): Promise<boolean> {
    return this.api.detachDataFromApplication(applicationId, dataApplicationId);
  }

  /**
   * Compose une `DataDescription` **non rattachée** sur une application **dédiée et jetable**, pour
   * les cas DAT qui testent le rattachement d'une donnée existante (formulaire d'ajout, recherche...).
   * Crée sa propre application (`createTestApplication`) plutôt que de réutiliser `firstApplication()` :
   * ce dernier est aussi la première application scannée par `applicationWithData()` (même tri/page
   * par défaut), et une ligne transitoirement rattachée là-bas peut en devenir la « première » (tri
   * par nom) le temps du test, cassant le `dataId` déjà résolu par un cas de lecture concurrent
   * (DAT-09/DAT-11 notamment). L'isolation sur une application dédiée élimine cette course.
   * L'appelant doit nettoyer en `finally` : supprimer la description (`deleteDataDescription`) puis
   * l'application (`removeApplication`).
   */
  async provisionUnattachedDataDescription(): Promise<{
    applicationId: string;
    description: { id: string; name: string };
  }> {
    const app = await this.createTestApplication(`E2E DAT ${Date.now()}`);
    const description = await this.createDataDescription({
      name: `E2E DAT ${Date.now()}`,
    });
    return { applicationId: app.id, description };
  }

  /**
   * Comme `provisionUnattachedDataDescription`, mais rattache immédiatement la description créée à
   * l'application dédiée (`attachDataToApplication`), pour fournir une ligne `DataApplication`
   * jetable aux cas qui la suppriment (DAT-10, DAT-12). L'appelant doit nettoyer en `finally` :
   * détacher la donnée (`detachDataFromApplication`, si le test ne l'a pas déjà supprimée
   * lui-même), supprimer la description (`deleteDataDescription`) puis l'application
   * (`removeApplication`).
   */
  async provisionAttachedData(): Promise<{
    applicationId: string;
    dataApplicationId: string;
    descriptionId: string;
  }> {
    const { applicationId, description } =
      await this.provisionUnattachedDataDescription();
    try {
      const dataApplication = await this.attachDataToApplication(
        applicationId,
        description.id,
      );
      return {
        applicationId,
        dataApplicationId: dataApplication.id,
        descriptionId: description.id,
      };
    } catch (err) {
      await this.deleteDataDescription(description.id);
      await this.removeApplication(applicationId);
      throw err;
    }
  }

  /**
   * Supprime une data description créée via l'UI (le formulaire ne restitue pas l'id) en la
   * retrouvant par son nom exact — les tests utilisent des noms `E2E … <timestamp>` uniques.
   */
  async deleteDataDescriptionByName(name: string): Promise<void> {
    const matches = await this.api.dataDescriptions(name);
    const found = matches?.find((d) => d.name === name);
    if (found) await this.api.deleteDataDescription(found.id);
  }

  /** Supprime une famille métier créée inline via l'UI, retrouvée par son chemin exact. */
  async deleteDataFamilyByPath(path: string): Promise<void> {
    const page = await this.api.dataFamilies("pageSize=100&page=0");
    const found = page?.results?.find((f) => f.path === path);
    if (found) await this.api.deleteDataFamily(found.id);
  }

  // --- Matrice des permissions (PRM-12) ---

  permsMatrix(): Promise<PermsMatrixEntry[] | null> {
    return this.api.permsMatrix();
  }

  updatePermsMatrix(
    body: PermsMatrixEntry[],
  ): Promise<PermsMatrixEntry[] | null> {
    return this.api.updatePermsMatrix(body);
  }
}

/** Détecte une liste de relations non vide quel que soit le nom du champ dans le DTO. */
function hasNonEmptyRelations(detail: Record<string, unknown>): boolean {
  const candidates = [
    "relations",
    "relationsAsSource",
    "relationsAsTarget",
    "relationships",
  ];
  return candidates.some(
    (key) =>
      Array.isArray(detail[key]) && (detail[key] as unknown[]).length > 0,
  );
}
