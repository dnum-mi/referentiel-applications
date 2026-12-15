# Permissions et sécurité

Cette page décrit le **modèle d'authentification et d'autorisation** du **Référentiel des Applications (RefApp)**, ainsi que les bonnes pratiques de sécurité associées. Elle a été rédigée en vérifiant chaque mécanisme directement dans le code du backend NestJS et du frontend Vue.

Le principe directeur est un modèle d'autorisation **à trois couches cumulatives** : les droits d'un utilisateur sont l'**union** de ses droits de rôle, de ses permissions individuelles et des permissions héritées de son statut d'acteur sur une application donnée. La décision finale suit une **sémantique OU** : il suffit de posséder _l'une_ des permissions requises pour qu'un accès soit accordé.

Les gardes indépendants se cumulent : une fonctionnalité en bêta exige sa capacité dédiée **et** son autorisation métier (voir §7.5).

> Pour les entités manipulées ici (`Actor`, `ActorType`, `Organization`, `User`), se reporter au [Modèle de données](./04-modele-de-donnees.md). L'architecture générale est décrite dans [Architecture](./02-architecture.md) et [Architecture backend](./08-architecture-backend.md), l'API dans [API](./05-api.md).

## Sommaire

- [1. Authentification](#1-authentification)
- [2. Modèle d'autorisation à trois couches](#2-modèle-dautorisation-à-trois-couches)
- [3. Rôles et mapping des permissions](#3-rôles-et-mapping-des-permissions)
- [4. Catalogue de l'énumération Permission](#4-catalogue-de-lénumération-permission)
- [5. Permissions par type d'acteur](#5-permissions-par-type-dacteur)
- [6. Scope administratif (périmètre organisationnel)](#6-scope-administratif-périmètre-organisationnel)
- [7. Mise en œuvre côté code](#7-mise-en-œuvre-côté-code)
- [8. Bonnes pratiques de sécurité](#8-bonnes-pratiques-de-sécurité)

## 1. Authentification

L'authentification repose sur un **OIDC standard (Authorization Code Flow), agnostique du fournisseur** (configuré par variables d'environnement `OIDC_JWKS_URL` / `OIDC_CONFIG_URL` / `OIDC_CLIENT_ID` / `OIDC_ISSUER` / `OIDC_AUDIENCES`), avec une vérification de jeton **JWT côté backend**. **En développement**, le fournisseur OIDC est un **Keycloak local** (realm `referentiel-applications` fourni dans `keycloak/`) ; **en production**, l'application s'interface avec le **fournisseur d'identité (SSO) de l'organisation** via ces mêmes variables. L'**email** est l'identifiant pivot des utilisateurs (`email @unique` dans `backend/prisma/schema/users.prisma`).

### 1.1. Chaîne d'authentification

```mermaid
flowchart LR
  U[Utilisateur] -->|login OIDC| IDP[Fournisseur OIDC\nKeycloak en dev · SSO de l'organisation en prod]
  IDP -->|JWT| FE[Frontend Vue\noidc-client-ts]
  FE -->|Authorization: Bearer JWT| BE[Backend NestJS\nAuthMiddleware]
  BE -->|vérif JWT via JWKS\n+ pivot email| BE
```

> La validation des jetons JWT est assurée directement dans le backend (voir §1.3).

### 1.2. Frontend (oidc-client-ts)

Le frontend pilote le flux **Authorization Code** via la librairie `oidc-client-ts`. Le `UserManager` est instancié dans `frontend/src/services/authentication.ts` :

- L'autorité OIDC et le `client_id` ne sont **pas codés en dur** : ils sont récupérés au démarrage auprès du backend (`getConfig()`), puis l'autorité est dérivée en retirant le suffixe `/.well-known/openid-configuration` de `oidcConfigUrl` (`authentication.ts:15`).
- Configuration du `UserManager` (`authentication.ts:17-26`) : `response_type: "code"`, `scope: "openid profile email"`, `redirect_uri` pointant vers `/oidc/callback`.
- Le `userStore` (Pinia) écoute les évènements OIDC (`addUserLoaded` / `addUserUnloaded`) pour maintenir l'état d'authentification et recharger le profil utilisateur (`frontend/src/stores/userStore.ts:13-28`).

> **Piège connu.** `oidc-client-ts` (comme `keycloak-js`) exige un **contexte HTTPS**. En HTTP simple, l'authentification se dégrade : boucles de redirection 302 et 401 intermittents. Toujours servir le frontend derrière TLS hors développement local.

### 1.3. Backend (AuthMiddleware)

Le backend revérifie systématiquement le jeton dans `backend/src/middlewares/auth.middleware.ts` (le middleware est branché dans `backend/src/app.module.ts`) :

- Le résolveur JWKS est créé avec `createRemoteJWKSet(new URL(this.oidc.jwksUrl))` ; les clés sont récupérées à la vérification d’un jeton, sans requête OIDC au démarrage.
- Deux modes d'authentification (`auth.middleware.ts:42-56`) :
  - **Jeton API** (en-tête `API_KEY_HEADER`) → résolution via `TokenService.findUserByToken`. Un token personnel utilise l'identité de son propriétaire ; un token de service utilise son mode enregistré (`machine` autonome ou `delegated` avec JWT humain et intersection des droits, §1.5).
  - **Bearer JWT** → vérification de la signature avec `jwtVerify`, de l’émetteur exact `OIDC_ISSUER`, d’au moins une audience de ressource de `OIDC_AUDIENCES` et de l’expiration obligatoire `exp`, puis `findOrCreateByEmail(payload.email)` (provisionnement à la volée de l'utilisateur sur la base de son email). L'e-mail est **normalisé en minuscules** avant recherche et création, et la recherche est insensible à la casse (#2501) : deux graphies du même compte ne créent plus deux utilisateurs. L'**email est l'identifiant pivot** : le modèle `User` n'a plus de champ `keycloakId` (l'`id` UUID interne reste la clé de liaison).
- Échappatoire de développement : seule la valeur exacte `DISABLE_JWT_VALIDATION=true`, avec `NODE_ENV=development` explicitement défini, autorise le décodage sans vérification de signature ni d'expiration. La configuration (`jwt-validation.config.ts`) est validée au démarrage et émet un avertissement quand ce mode est actif. Une activation hors développement, y compris si `NODE_ENV` est absent, empêche le démarrage. Les valeurs `false`, `0`, une chaîne vide ou une variable absente conservent la vérification JWT, quel que soit `AUTH_LEVEL_MODE`.
- En cas d'absence d'utilisateur, réponse **401**. Sur exception, `UnauthorizedException`.
- Une fois l'utilisateur résolu, le middleware calcule ses permissions de rôle et les attache à la requête :
  `req.user = { ...user, permissions: roleToPermissions(user.role) }` (`auth.middleware.ts:63-66`).
- Chaque passage est journalisé via `UserConnexionLogService.log(user.id)` (une entrée par utilisateur par jour, cf. `UserConnexionLog`).

La configuration OIDC backend est centralisée dans `backend/src/config/configs/oidc.config.ts` : `OIDC_JWKS_URL`, `OIDC_CONFIG_URL`, `OIDC_CLIENT_ID`, `OIDC_ISSUER` et `OIDC_AUDIENCES` sont **obligatoires**, y compris avec le bypass de développement (le service lève une erreur au démarrage si elles manquent). Cette configuration étant générique, le même code fonctionne avec le **Keycloak local** (dev) comme avec le **fournisseur d'identité (SSO) de l'organisation** (prod) : aucun fournisseur n'est codé en dur.

Le profil JWT humain exige `iss`, `aud`, `exp`, `sub` et `email`. L’émetteur est comparé exactement à la configuration, sans normaliser son chemin ou sa barre finale. Une audience `aud` chaîne ou tableau est acceptée si elle contient au moins une audience de ressource configurée. `exp` doit être numérique et dans le futur ; un éventuel `nbf` est également vérifié. `sub` est un sujet opaque non vide : il n’est pas comparé à l’e-mail. `email` est une chaîne non vide utilisée pour retrouver le compte. Ce profil ne rend pas `iat` obligatoire et ne prétend pas implémenter intégralement le profil de jeton d’accès RFC 9068.

Le contrôle est identique pour un Bearer humain direct et pour le JWT humain accompagnant un token de service `delegated`. Les tokens personnels et de service `machine` conservent leur propre authentification. Une erreur de profil JWT est refusée avant la recherche ou la création du compte et avant tout appel à `userinfo`. Le bypass de développement conserve le décodage prévu pour les fixtures ; il ne doit pas être utilisé pour valider le contrat du fournisseur.

`OIDC_ISSUER` et `OIDC_AUDIENCES` sont une politique serveur, non exposée par `/config`. `OIDC_CLIENT_ID` reste le client frontend : il n’est jamais utilisé comme audience API par défaut. Le contrôle existant de `userinfo` signé reste distinct et attend toujours l’audience du client OIDC, avec le sujet et l’émetteur de référence. Pour les valeurs locales et la migration des environnements, voir [Exploitation et déploiement](./12-exploitation-deploiement.md#migration-du-profil-jwt-2924).

### 1.4. Niveau d'authentification : carte agent ou double authentification (#1985)

Le SSO de l'organisation admet plusieurs modes de connexion (carte agent, mot de passe avec double authentification, mot de passe seul). RefApp lit, sur l'**access token**, puis sur `userinfo` si le repli est activé et si le mode manque (jamais l'id token, cf. ADR-0005), un claim de mode d'authentification déclaré côté fournisseur — nom et valeurs fortes entièrement configurables (`AUTH_LEVEL_*`, voir [API](./05-api.md)) — et en déduit un niveau `strong`, `weak` ou `unknown` (module pur `backend/src/auth-level/auth-level.ts`). Un claim absent vaut toujours **faible** ; une liste explicite de fournisseurs fédérés de confiance (`AUTH_LEVEL_TRUSTED_IDPS`, vide par défaut) ne comble que l'absence de mode après ce repli, jamais un mode faible transmis par l'une des deux sources. Le repli exige un sujet non vide dans le jeton de référence et identique dans `userinfo` ; une réponse signée doit aussi porter l’émetteur du jeton et l’audience du client. Trois modes (`AUTH_LEVEL_MODE`) : `off` (défaut, aucune évaluation), `observe` (niveau journalisé et exposé, droits intacts — l'étape de mesure avant toute activation, cf. le runbook d'[Exploitation](./12-exploitation-deploiement.md)) et `enforce`.

Depuis la décision métier du 14 septembre 2026, en `enforce`, une session faible ou inconnue est **refusée sur toutes les routes protégées**, y compris les lectures, `GET /users/me`, les préférences et les abonnements. `AuthMiddleware` répond avant de renseigner `req.user` et avant d'appeler les contrôleurs :

```json
{
  "statusCode": 403,
  "strongAuthRequired": true,
  "message": "L'accès au référentiel nécessite une authentification forte (carte agent ou double authentification).",
  "authLevel": { "level": "weak", "downgraded": true, "reason": "weak-method" }
}
```

Le refus ne contient aucune identité, permission, organisation ou valeur brute du claim. Un `401` déclencherait une boucle de connexion SSO ; ce `403` affiche un écran de reconnexion. Aucun rôle n'est modifié en base. Une impersonation active est clôturée hors maintenance et son état navigateur est purgé. Les contrôles défensifs des services (`stepDown`, permissions d'acteur) sont conservés, mais une session faible est arrêtée en amont.

Les jetons personnels (`x-refapp-token`) restent hors du contrôle du niveau SSO. Un token de service en mode `machine` reste également autonome ; en mode `delegated`, le JWT humain obligatoire est soumis au même contrôle qu'une connexion directe (§1.5). Les routes publiques de configuration et de santé restent disponibles pour démarrer l'application. `off` et `observe` ne bloquent pas l'accès ; ils ne constituent donc pas une protection active.

`UserConnexionLog` enregistre une ligne par utilisateur, jour et contexte (niveau, mode, fournisseur et source) avec la valeur brute du claim, le fournisseur et la source (`authSource` : `token`, `userinfo`, ou `null` si inconnue). Deux valeurs encore classées faibles sont conservées séparément ; les requêtes répétées et concurrentes du même contexte sont dédoublonnées. Les anciennes lignes gardent une source inconnue, sans attribution rétrospective.

`GET /users/:id/connexion-logs` expose les 30 derniers contextes quotidiens (niveau, mode, fournisseur et source) au rôle administrateur uniquement. Un administrateur de périmètre doit avoir la cible dans son périmètre ; une simple délégation `AdminPanelManage` ne suffit pas. La même règle protège `GET /users/:id/permission-logs`. Une session rétrogradée est refusée. Le diagnostic est accessible via **Administration → Utilisateurs & droits → Gestion des utilisateurs → Consultation → Connexions**, dans une fenêtre dédiée, sans exposer l’empreinte interne de dédoublonnage.

### 1.5. Appels via un système tiers (#1988)

Le type `system` du ticket correspond au type `bot` du compte de service dans le modèle. L'administrateur choisit un mode enregistré sur le token (`Token.serviceMode`, enum `ServiceTokenMode`) :

- `machine` : traitement autonome, authentifié par `x-refapp-token` seul. Le principal reste le compte de service avec les droits globaux et le rôle plafonnés par le token, et son périmètre organisationnel. Un acteur attribué au bot ne relève pas le plafond du token. Un en-tête `Authorization` supplémentaire ne change ni le mode ni l'identité.
- `delegated` : appel au nom d'un utilisateur, avec token de service **et** JWT humain obligatoires. Retirer le JWT ou demander le mode machine dans un en-tête ou un paramètre ne change pas le mode enregistré.

En mode `delegated`, les deux identités sont vérifiées séparément : token API actif, non expiré, compte de service non bloqué ; JWT SSO vérifié, email valide, compte humain existant et non bloqué. Le JWT d'un inconnu ou d'un compte `bot` ne provisionne aucun utilisateur. Un token délégué présenté sans JWT est refusé, même si le service est administrateur. Les appels directs par JWT et les tokens personnels conservent leurs modes d'authentification.

En mode délégué, les permissions globales sont calculées séparément (rôle et permissions individuelles), puis intersectées. Pour chaque application, les droits de l'humain incluent également ses acteurs email, ses groupes, le type d'acteur par défaut et la projection de son rôle dans son périmètre. Le service les plafonne par ses permissions globales et la projection de son rôle dans son propre périmètre ; ses éventuels acteurs ou le type par défaut ne peuvent pas relever ce plafond. La garde et `my-perms` utilisent le même résultat, puis appliquent le OU entre permissions requises **après** l'intersection.

| Utilisateur humain                   | Token de service | Résultat                                                        |
| ------------------------------------ | ---------------- | --------------------------------------------------------------- |
| VISITOR sans droit d'acteur          | READER           | VISITOR, sans accès supplémentaire aux onglets applicatifs      |
| VISITOR acteur avec droit d'écriture | READER           | Écriture refusée, lecture limitée aux droits communs            |
| VISITOR acteur avec droit d'écriture | ADMIN            | Écriture d'acteur conservée, aucun droit d'administration gagné |
| ADMIN                                | READER           | Droits plafonnés au niveau READER                               |
| Inconnu de RefApp                    | Tout rôle        | 401, aucun compte créé                                          |

Le rôle visible est le minimum des deux rôles. Les périmètres emboîtés retiennent le plus étroit pour les services qui lisent directement le principal ; les deux périmètres originaux sont conservés pour le calcul applicatif. Des périmètres disjoints sont refusés (403), même si une application possède des acteurs dans les deux organisations : aucun périmètre unique commun ne peut être représenté pour les opérations d'administration. Un périmètre enregistré sans relation exploitable est aussi refusé. La réponse `users/me` conserve les permissions effectives, sans exposer l'identité interne du service.

La création et la régénération de tokens sont refusées dans ce contexte délégué, afin de ne pas fabriquer un secret qui échapperait ensuite au plafond du service. Un compte `bot`, même administrateur et autonome, ne peut pas créer ni régénérer de token : il ne peut pas devenir distributeur de secrets ni choisir un nouveau mode via l'API. La création de tokens tiers et leur révocation restent réservées à `GlobalAdminManage` ; un créateur qui perd cette permission ne peut plus révoquer son token tiers. Les tokens personnels restent révocables par leur propriétaire ou un administrateur. Le header d'impersonation et la route de début d'impersonation sont refusés pour une identité déléguée.

**Migration des intégrations :** la migration SQL renseigne `machine` pour les tokens existants, sans modifier leur hash, leur expiration ou leurs droits. Ils continuent à fonctionner sans JWT. L'API de création conserve `machine` comme défaut pour les anciens clients administrateurs ; le formulaire propose les deux modes et présélectionne `delegated`. Les tokens personnels ignorent ce champ et leur DTO refuse qu'il soit fourni. Le mode ne peut être modifié après création, y compris à la régénération : un changement d'usage nécessite révocation et création par un administrateur. Les intégrations agissant au nom d'une personne doivent utiliser un nouveau token `delegated` et transmettre son JWT. Les réglages de validation JWT et de niveau SSO sont conservés.

**Régénération des jetons.** Elle exige une connexion humaine directe et `GlobalAdminManage` ; les comptes de service, appels délégués et sessions d’impersonation sont refusés. Comme à la création, l’échéance doit être valide, strictement future et au plus à un an calendaire. Un jeton actif ou expiré peut être renouvelé : le nouveau secret, l’échéance et le statut actif sont enregistrés ensemble, sans changer le mode ni les droits ; l’ancien secret est immédiatement invalidé. Un jeton révoqué ne peut pas être renouvelé, y compris en cas de révocation concurrente. La détection tardive de l’expiration d’un ancien secret ne peut pas écraser un renouvellement ou une révocation.

**Déploiement progressif et retour arrière :** le hash stocké d'un token délégué est préfixé par `delegated:`, y compris après régénération. La contrainte SQL `Token_service_mode_hash_check` impose la correspondance entre le mode et ce préfixe : une régénération tentée par un ancien backend échoue avant de remplacer le secret. Un ancien backend, qui ne cherche que `SHA512(secret)`, ne peut pas reconnaître le token délégué : il répond 401 au lieu d'accorder les droits machine du service. Les tokens machine et personnels conservent leur format de hash. Les appels délégués et leur régénération ne sont disponibles que sur les serveurs exécutant cette version ou une version compatible.

Les régressions sont couvertes par `delegated-auth.spec.ts`, `auth.middleware.spec.ts`, `delegated-auth.e2e-spec.ts` et `token-lifecycle.e2e-spec.ts` : signature JWT, identité inconnue ou bloquée, absence de JWT, intersection des droits, acteurs et périmètres, baisse de rôle à la requête suivante, expiration/révocation, création de secrets et impersonation.

## 2. Modèle d'autorisation à trois couches

L'autorisation combine **trois sources de permissions cumulatives**. La fusion et la décision sont centralisées dans `backend/src/common/service/check-permissions.service.ts`, méthode `can()`.

> **Permission effective = (permissions de rôle) ∪ (permissions individuelles) ∪ (permissions de type d'acteur sur cette application)**

```mermaid
flowchart TD
  R["Couche 1 — Rôle global\nroleToPermissions(user.role)\n→ user.permissions"]
  I["Couche 2 — Permissions individuelles\nUser.additionalPermissions"]
  A["Couche 3 — Type d'acteur sur l'app\ngetUserAppPermissions(applicationId, user)\n+ rôle projeté getUserRolePermissions"]
  U(("Union — Set\n.some(perm ∈ requises)"))
  R --> U
  I --> U
  A --> U
  U -->|au moins une permission requise présente| OK[Accès accordé]
  U -->|aucune| KO[403 Forbidden]
```

Extrait du cœur de décision (`check-permissions.service.ts:36-44`) :

```ts
const userPermissions = new Set([
  ...user.permissions,
  ...user.additionalPermissions,
  ...(user.appPerms ?? []),
]);
const hasPermissions = Array.from(userPermissions).some((userPermission) =>
  permissions.includes(userPermission),
);
return hasPermissions;
```

Points clés :

- Si aucune permission n'est requise (`!permissions?.length`), l'accès est **accordé** sans contrôle (`can():24`).
- La **couche 3 n'est calculée que si un `applicationId` est fourni** (`can():25-35`). Elle agrège deux sous-ensembles : les permissions d'acteur (`getUserAppPermissions`) et le rôle projeté sur l'application en tenant compte du scope (`getUserRolePermissions`), affectés à `user.appPerms`.
- La sémantique est un **OU logique** (`.some(...)`) : posséder une seule des permissions requises suffit.

### Couche 1 — Rôle global cumulatif

L'énumération `Roles` (`backend/prisma/schema/users.prisma:46-52`) est **hiérarchique et cumulative** :

`VISITOR < READER < CONTRIBUTOR < ADMIN`

Le mapping rôle → permissions est défini dans `backend/src/permissions/role-to-permissions.ts`, sous forme d'ensembles imbriqués : chaque niveau **étend** le précédent (`READ_PERMISSIONS` inclut `NONE_PERMISSIONS`, etc.). Les permissions de rôle sont calculées par `roleToPermissions(user.role)` et stockées dans `user.permissions` au moment de l'authentification.

### Couche 2 — Permissions individuelles

Le champ `User.additionalPermissions` (`backend/prisma/schema/users.prisma:41`, type `Permission[]`) permet d'accorder des permissions **supplémentaires** à un utilisateur précis, indépendamment de son rôle (anciennement nommé _capabilities_). Toute modification est **auditée** via `UserPermissionLog` (`backend/prisma/schema/user-log.prisma:2-10`), qui conserve `userId`, `changedById`, le `role` et les `additionalPermissions` au moment du changement, ainsi que `createdAt`.

Depuis #2498, cette couche est **bornée** : `UpdateUserDto` n'accepte que les permissions **déléguables** (`DELEGABLE_PERMISSIONS` dans `backend/src/permissions/role-to-permissions.ts` : `CreateApplication`, `CreateGlobalReport`, `DataExport`, `MDITList`, `QualityCampaignManage`, `MditCampaignManage`, `TechnologyList`, soit la liste proposée par le panneau d'administration) — `AdminPanelManage`, `DeleteApplication` ou une permission applicative sont refusées (400). Depuis #2608, `QualityCampaignManage` et `MditCampaignManage` font exception au reste du socle Administrateur (`ADMIN_PERMISSIONS`) : elles **ne sont jamais accordées par le rôle**, y compris à un `ADMIN` global — elles doivent systématiquement transiter par cette couche 2, exactement comme pour un utilisateur délégué non-admin. En complément, l'**administration des utilisateurs** (édition des droits, blocage, impersonation, périmètre d'un compte de service) exige le **rôle** `ADMIN` et pas seulement la permission `AdminPanelManage` (`ScopedPermissionService.assertIsAdministrator`, `UserService.startImpersonation` #2505), et un administrateur ne peut pas modifier ses **propres** rôle, périmètre ou permissions déléguées. Côté jetons API, le plafonnement du rôle par le jeton s'applique aussi aux `additionalPermissions` du compte impersonné (#2504) : un jeton émis plus faible que son compte ne les porte pas.

### Couche 3 — Permissions par type d'acteur sur une application

Un utilisateur peut être déclaré **acteur** d'une application via son `ActorType` (MOA, MOE, RSSI, etc.). Il hérite alors de la matrice `AppPermissions` associée à ce type d'acteur, **uniquement pour l'application concernée**. La résolution se fait dans `getUserAppPermissions(applicationId, user)` (`check-permissions.service.ts:47-83`) selon **deux canaux** :

- **Canal email** : un `Actor` de l'application dont l'`email` est celui de l'utilisateur **sans tenir compte de la casse** (#2501 : e-mails d'acteurs et d'utilisateurs stockés en minuscules, comparaison `mode: "insensitive"`, migration de rattrapage `20260904090000_lowercase_emails`) et `isGroup = false` (`check-permissions.service.ts:51-55`).
- **Canal organisation de groupe** : si l'utilisateur a une organisation (`user.organization.path`), une requête SQL (`QueryBuilderGroupActor.buildByApplication`) retrouve les acteurs **de groupe** (`isGroup = true`) dont l'organisation est un **ancêtre** de celle de l'utilisateur, via une comparaison de chemins matérialisés : `lower('<path utilisateur>') LIKE lower(o.path) || '%'` (`backend/src/common/service/prisma-query-builder.service.ts`).

Pour chaque type d'acteur retenu, la matrice `AppPermissions` est convertie en liste de permissions par `transformAppPermissionsObjectToArray` (`backend/src/common/utils/types.ts:38-47`), qui ne conserve que les champs booléens à `true` correspondant à une valeur de l’énumération `Permission`, à l’exception de `AppWritePriority`, réservée à la capacité individuelle.

S'ajoute à cette couche le **rôle projeté sur l'application** (`getUserRolePermissions`, `check-permissions.service.ts:85-126`) : sans scope, l'utilisateur dispose de toutes les permissions applicatives de son rôle (`roleToAppPermissions(user.role)`) ; avec un scope, ces permissions ne sont accordées que si l'application relève bien de ce périmètre (voir [section 6](#6-scope-administratif-périmètre-organisationnel)).

## 3. Rôles et mapping des permissions

Le tableau ci-dessous restitue les **permissions globales** attribuées à chaque rôle, telles que définies par les ensembles imbriqués de `role-to-permissions.ts` (`roleToPermissions`). L'héritage est **cumulatif** : chaque rôle possède tout ce que possède le rôle inférieur.

| Permission globale   | VISITOR | READER | CONTRIBUTOR | ADMIN |
| :------------------- | :-----: | :----: | :---------: | :---: |
| `AppRead`            |    ✓    |   ✓    |      ✓      |   ✓   |
| `AppList`            |    ✓    |   ✓    |      ✓      |   ✓   |
| `ReportRead`         |    ✓    |   ✓    |      ✓      |   ✓   |
| `ReportPost`         |    ✓    |   ✓    |      ✓      |   ✓   |
| `MDITList`           |         |   ✓    |      ✓      |   ✓   |
| `CreateApplication`  |         |        |      ✓      |   ✓   |
| `CreateGlobalReport` |         |        |      ✓      |   ✓   |
| `ReportManage`       |         |        |      ✓      |   ✓   |
| `OrganizationManage` |         |        |             |  ✓\*  |
| `ActorTypeManage`    |         |        |             |  ✓\*  |
| `ActorTypeDelete`    |         |        |             |  ✓\*  |
| `AdminPanelManage`   |         |        |             |   ✓   |
| `GlobalAdminManage`  |         |        |             |  ✓\*  |
| `DataExport`         |         |        |             |   ✓   |
| `DeleteApplication`  |         |        |             |   ✓   |
| `ActorTypePost`      |         |        |             |  ✓\*  |

\* `ActorTypePost`, `ActorTypeManage`, `ActorTypeDelete`, `GlobalAdminManage` et `OrganizationManage` ne sont accordées qu'à un administrateur
**sans périmètre organisationnel** (#2446, #2800, `SCOPED_ADMIN_EXCLUDED_PERMISSIONS`). Un administrateur
de périmètre garde `AdminPanelManage`, qui ne lui ouvre plus que l'administration des utilisateurs
et des acteurs de son périmètre (cf. [section 6.4](#64-effet-sur-les-onglets-dadministration)).

Symétriquement, `roleToAppPermissions(role)` projette un rôle en **permissions applicatives** (utilisé par la couche 3 lorsqu'aucun scope ne restreint l'utilisateur) :

- **VISITOR** : aucune permission applicative (`[]`).
- **READER** : `ActorRead`, `ComplianceRead`, `HostingRead`, `RelationRead`, `LinkRead`, `MetadataRead`.
- **CONTRIBUTOR** : les lectures READER + `AppWrite`, `ActorWrite`, `ComplianceWrite`, `HostingWrite`, `RelationWrite`, `LinkWrite`.
- **ADMIN** : identique à CONTRIBUTOR au niveau applicatif (`ADMIN_APP_PERMISSIONS = WRITE_APP_PERMISSIONS`).

> **Deux niveaux d'administration.** Le rôle `ADMIN` ci-dessus est le niveau _global_ (sans
> scope → droits de rôle sur **toutes** les applications) ou _de périmètre_ (avec `scopeOrganization` →
> sur les apps du périmètre, cf. [section 6](#6-scope-administratif-périmètre-organisationnel)). Les
> droits d'un acteur sur son application proviennent exclusivement de la matrice `AppPermissions`
> configurée pour son type d'acteur.

## 4. Catalogue de l'énumération Permission

L'énumération `Permission` (`backend/prisma/schema/permissions.prisma:59-105`) distingue les permissions **globales** (portée transverse) des permissions **applicatives** (portée par application). Les permissions applicatives suivent majoritairement un couple lecture/écriture.

### 4.1. Permissions globales

| Permission              | Rôle                                                                                                                                   |
| :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| `CreateApplication`     | Créer de nouvelles applications                                                                                                        |
| `DeleteApplication`     | Supprimer une application                                                                                                              |
| `CreateGlobalReport`    | Créer des signalements globaux                                                                                                         |
| `MDITList`              | Voir la liste des applications sur le TIME / MDIT                                                                                      |
| `AppList`               | Voir la liste des applications                                                                                                         |
| `DataExport`            | Exporter les données (export Excel)                                                                                                    |
| `AdminPanelManage`      | Administrer les utilisateurs et les acteurs (dans son périmètre s'il en a)                                                             |
| `GlobalAdminManage`     | Administrer les réglages transverses — administrateur sans périmètre uniquement                                                        |
| `ActorTypePost`         | Créer un type d'acteur                                                                                                                 |
| `ActorTypeManage`       | Éditer un type d'acteur                                                                                                                |
| `ActorTypeDelete`       | Supprimer un type d'acteur                                                                                                             |
| `OrganizationManage`    | Gérer les organisations (créer, modifier, supprimer)                                                                                   |
| `ColumnRead`            | Voir les colonnes de synthèse (socle Lecteur)                                                                                          |
| `QualityCampaignManage` | Gérer les campagnes de mise en qualité (jamais par défaut, même pour un ADMIN global — déléguable, #2608)                              |
| `MditCampaignManage`    | Gérer les campagnes de dette IT / millésimes (jamais par défaut, même pour un ADMIN global — déléguable, #2608)                        |
| `TechnologyList`        | Consulter la vue Technologies dans son périmètre fonctionnel (automatique pour ADMIN, déléguable aux lecteurs et contributeurs, #2801) |

Quatre valeurs sont à la fois **globales** (socle Visiteur, cf. §3) et **applicatives** (colonnes de la matrice §4.2) : `AppRead`, `DataRead`, `ReportRead`, `ReportPost`. Comme le socle les accorde à tout utilisateur authentifié, leur colonne dans la matrice des types d'acteur est **sans effet** — la matrice ne les propose plus en retrait (#2510). Depuis #2506, `DeleteApplication` protège bien la route `DELETE /applications/:id` (auparavant `AdminPanelManage`).

L'export individuel de fiche produit (`POST /applications/:applicationId/export/powerpoint`,
#434) utilise `AppRead`. Il ne requiert pas `DataExport`, qui protège l'export Excel de masse.
La sélection exportée se limite aux informations générales, aux noms alternatifs et aux tags ;
elle exclut la dette technique et les contacts pour tous les rôles. Chaque demande est tracée
dans `ActionLog`, y compris l'identité réelle en cas d'impersonation.

**Revue des corrélations.** Consulter les suggestions, lancer la détection, accepter ou rejeter
une paire exige `GlobalAdminManage` sur chacune des quatre routes `/correlation-suggestions`
(`CorrelationSuggestionController`). L'onglet d'administration applique le même contrôle.
Cette permission est réservée aux administrateurs sans périmètre ; les droits d'acteur et
`RelationWrite` sur une fiche n'ouvrent pas cette revue transverse. `GlobalAdminManage` ne fait
pas partie des capacités déléguables. Activer `CORRELATION_CRON_ENABLED` ne change pas les
droits des utilisateurs. L'acceptation conserve l'identifiant du relecteur et la date, et crée
les métadonnées de relation sur les deux fiches ; aucune fusion de données n'est effectuée.

### 4.2. Permissions applicatives (par application)

| Permission (lecture) | Permission (écriture) | Domaine                                                                                                                                                                             |
| :------------------- | :-------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AppRead`            | `AppWrite`            | Informations de base de l'application                                                                                                                                               |
| `ActorRead`          | `ActorWrite`          | Acteurs                                                                                                                                                                             |
| `ComplianceRead`     | `ComplianceWrite`     | Conformités                                                                                                                                                                         |
| `HostingRead`        | `HostingWrite`        | Hébergement                                                                                                                                                                         |
| `RelationRead`       | `RelationWrite`       | Relations inter-applications                                                                                                                                                        |
| `LinkRead`           | `LinkWrite`           | Liens externes                                                                                                                                                                      |
| `MetadataRead`       | _(aucune)_            | Historique des métadonnées (généré automatiquement, pas d'écriture)                                                                                                                 |
| `DataRead`           | `DataWrite`           | Données de l'application (onglet Données) ; `DataWrite` est aussi une permission **globale** du socle Contributeur pour le catalogue partagé (descriptions, familles, sensibilités) |
| `TechnologyRead`     | `TechnologyWrite`     | Stack technique (onglet Technologies) ; `TechnologyRead` n'est **pas** au socle global (#2088)                                                                                      |

Permissions applicatives **autonomes** (sans couple lecture/écriture) et signalements :

| Permission         | Rôle                                                                         |
| :----------------- | :--------------------------------------------------------------------------- |
| `AppWritePriority` | Modifier la priorité de redémarrage (R0–R3). Lecture couverte par `AppRead`. |
| `ReportRead`       | Voir les signalements                                                        |
| `ReportPost`       | Créer des signalements sur une application                                   |
| `ReportManage`     | Gérer (modifier / supprimer) les signalements                                |

### 4.3. Cas particulier : `AppWritePriority` dissociée de `AppWrite`

La permission `AppWritePriority` permet de définir ou d’effacer la priorité de redémarrage. Aucun rôle ne l’accorde automatiquement, même administrateur (#3260). Elle est attribuable uniquement dans les capacités individuelles de l’utilisateur, selon les règles habituelles de délégation. Elle ne figure plus dans la matrice ni dans son API. Les anciennes valeurs de matrice sont ignorées, y compris pour les acteurs par groupe et le type d’acteur par défaut. La lecture reste couverte par `AppRead`, sans changement.

À la création, `CreateApplication` reste nécessaire. Sans capacité individuelle `AppWritePriority`, la priorité envoyée est ignorée et enregistrée à `null`, y compris lors d’un import. Les droits du type d’acteur Créateur ne sont pas utilisés pour autoriser la priorité initiale.

En modification, `AppWrite` ou `AppWritePriority` permet d’accéder au PATCH. `AppWrite` seul ne permet pas de changer la priorité ; `AppWritePriority` seul ne permet pas de modifier les autres champs. Sans droit sur la priorité, sa valeur envoyée est ignorée.

Le formulaire propose « Non renseignée ». Dans l’API, `priorityRestart: null` efface la valeur ; omettre le champ conserve la valeur existante. Les valeurs R0, R1, R1_STAR, R2 et R3 restent inchangées ; les autres valeurs sont refusées.

Aucune migration de données n’est nécessaire. Au déploiement, les utilisateurs autorisés uniquement par leur rôle ou leur type d’acteur perdent ce droit : attribuer explicitement les capacités nécessaires. Les priorités déjà enregistrées sont conservées. La colonne historique en base est conservée pour éviter une migration destructive, mais elle n’accorde plus aucun droit.

### 4.4. Politique de lecture globale (état des lieux)

Certaines lectures ne sont conditionnées à **aucune** permission applicative, seulement à l'authentification : la liste des signalements d'une application, l'historique des modifications (`Metadata`) et l'administrateur à contacter de l'utilisateur courant (`GET /users/me/contact-admin`, qui n'expose que l'e-mail d'un administrateur). C'est un choix historique (« tout utilisateur authentifié voit le catalogue »), pas une erreur d'implémentation ; sa remise à plat (restreindre, ou assumer et documenter) est tracée dans #2509 et relève du métier. Tant qu'elle n'est pas tranchée, **ne pas** ajouter de nouvelle lecture globale sans la faire figurer ici. L'arbitrage #2375 est appliqué à la vue Technologies par #2801, selon les règles ci-dessous.

### 4.5. Accès à la vue transverse Technologies (#2801)

La capacité `TechnologyList`, libellée **Consulter les technologies** dans les capacités d'un utilisateur, est accordée automatiquement par le rôle `ADMIN`, avec ou sans périmètre. Les administrateurs existants y accèdent donc sans attribution individuelle. Pour les profils lecture et écriture, elle doit être attribuée explicitement par un administrateur global. La migration ajoute uniquement la permission ; les droits automatiques sont calculés à partir du rôle, sans modifier `additionalPermissions`.

| Capacité                | Profil              | Périmètre fonctionnel  | Accès à la vue                                           |
| :---------------------- | :------------------ | :--------------------- | :------------------------------------------------------- |
| Automatique par le rôle | ADMIN               | Organisation définie   | Applications de cette organisation et de ses descendants |
| Automatique par le rôle | ADMIN               | Aucun                  | Toutes les applications éligibles du référentiel         |
| Absente                 | READER, CONTRIBUTOR | Avec ou sans périmètre | Refusé                                                   |
| Attribuée explicitement | READER, CONTRIBUTOR | Organisation définie   | Applications de cette organisation et de ses descendants |
| Attribuée explicitement | READER, CONTRIBUTOR | Aucun                  | Toutes les applications éligibles du référentiel         |

Dans le formulaire de droits, la capacité est cochée et non modifiable pour un administrateur. Changer son rôle ne copie pas ce droit automatique dans ses capacités individuelles : une rétrogradation vers lecture ou écriture retire l'accès, sauf délégation explicite conservée.

Le périmètre fonctionnel est `scopeOrganization`, distinct de l'organisation de rattachement `organization`. Une application appartient au périmètre si un de ses acteurs **ou une de ses directions métier** est rattaché à une organisation de ce périmètre. Une application partagée avec une autre organisation reste visible lorsqu'elle appartient aussi au périmètre autorisé. Un périmètre renseigné mais inexploitable est refusé, jamais assimilé à un accès global.

Le menu, le plan du site et l'accès direct à `/technologies` appliquent le contrôle de capacité et de profil. L'API `GET /technologies/end-of-life` impose la même autorisation puis filtre les données côté serveur avant pagination et calcul du total. Les recherches, filtres d'organisation et de statut ne peuvent élargir cette sélection. Un changement d'utilisateur, de capacité ou de périmètre invalide les données de la page et ses réponses en attente.

En cas d'accès direct refusé à `/technologies` ou à son ancienne adresse `/fins-de-vie`, l'utilisateur
revient à l'accueil avec le message « Accès interdit : vous ne disposez pas des droits nécessaires pour
consulter les technologies de ce périmètre. » Si la consultation est refusée en cours de session,
les résultats sont effacés et les exports en attente sont invalidés. Le retrait du seul droit
`DataExport` laisse les résultats consultables.

Le journal des actions conserve la date et l'heure de chaque requête de consultation ou d'export,
le chemin sans les paramètres de recherche, le statut HTTP, l'identité, le rôle ou la capacité
et le périmètre effectifs au moment de la requête. Une modification ultérieure des habilitations
ne change pas cet historique. Les autres lectures du catalogue ne sont pas journalisées par ce mécanisme.

La page s'ouvre avec **Toutes les technologies (y compris à jour)** sélectionné. Les filtres de fin de vie restent disponibles. Pour les clients API existants, l'absence de filtre `status` conserve le comportement historique centré sur les échéances ; la page transmet explicitement `status=all` par défaut.

Le filtre `technologyEolStatus` du catalogue exige les mêmes droits et le même périmètre que cette
vue. L'export Excel transverse exige en plus `DataExport` et reprend les filtres sans pagination.
Dans l'export du catalogue, la feuille **Technologies** ne contient que les technologies des
applications pour lesquelles le demandeur dispose de `TechnologyRead` ; la capacité `DataExport`
ne donne pas à elle seule un nouveau droit de lecture sur la stack technique.

Cette première version ne prend pas en charge la vue pour les utilisateurs standards (`VISITOR`) et n'ajoute pas les applications hors périmètre accessibles par un droit d'acteur. Les droits `TechnologyRead` et `TechnologyWrite` des fiches applications gardent leur fonctionnement : la nouvelle capacité n'accorde aucun droit d'écriture et son absence ne retire pas un droit existant sur une fiche.

## 5. Permissions par type d'acteur

La matrice `AppPermissions` (`backend/prisma/schema/permissions.prisma:5-52`) est en relation **1:1** avec `ActorType` (champ `actorTypeId @unique`, `onDelete: Cascade`). Chaque type d'acteur (MOA, MOE, RSSI, Architecte applicatif/technique, TMA, Exploitation, RSIMM, CPD, ProductOwner, ProductManager, Hébergement, Autre…) porte ainsi son propre jeu de booléens : `AppRead`, `AppWrite`, `ActorRead`/`ActorWrite`, `ComplianceRead`/`ComplianceWrite`, `HostingRead`/`HostingWrite`, `MetadataRead`, `RelationRead`/`RelationWrite`, `LinkRead`/`LinkWrite`, `ReportRead`/`ReportPost`/`ReportManage`.

Le catalogue des types d’acteur est partagé entre toutes les organisations. Ses opérations d’administration ne sont pas délégables.

| Profil                            | Créer | Renommer | Supprimer | Modifier la matrice |
| --------------------------------- | ----- | -------- | --------- | ------------------- |
| Visiteur, lecteur ou contributeur | Non   | Non      | Non       | Non                 |
| Administrateur de périmètre       | Non   | Non      | Non       | Non                 |
| Administrateur global             | Oui   | Oui      | Oui       | Oui                 |

Les routes d’écriture exigent `GlobalAdminManage` et renvoient `403 Forbidden` aux autres profils. À la création, le type hérite des droits du rôle choisi. Renommer le type conserve ces droits.

La suppression d'un type d'acteur encore utilisé est refusée avec `409 Conflict`, même pour
un acteur de groupe ou sans application. Il faut d'abord réaffecter ou retirer les acteurs
concernés. La clé étrangère `Actor.actorTypeId` est restrictive pour empêcher également un
détachement lors d'un rattachement concurrent. Le refus conserve les acteurs et la matrice
de permissions du type. Un administrateur global peut supprimer un type inutilisé et sa
ligne `AppPermissions` est supprimée en cascade ; le type système `isDefault` reste protégé.

Ces permissions ne s'appliquent **qu'à l'application** dont l'utilisateur est acteur, via les deux canaux décrits en [couche 3](#couche-3--permissions-par-type-dacteur-sur-une-application) :

- **Canal email** — l'utilisateur est directement nommé acteur de l'application (`Actor.email` égal à l'e-mail de l'utilisateur, insensible à la casse depuis #2501, `isGroup = false`).
- **Canal organisation de groupe** — l'utilisateur appartient (par chemin organisationnel) à une organisation déclarée **acteur de groupe** de l'application (`isGroup = true`).

> Pour la définition des entités `Actor`, `ActorType`, `RoleType` et `Organization` (chemins matérialisés, codes d'acteur, mutualisation des matrices de permissions par type de rôle fonctionnel), se reporter au [Modèle de données](./04-modele-de-donnees.md).

### 5.1. Types de rôles fonctionnels (#3437, #3474, #3475)

Le modèle `RoleType` (et sa table 1:1 `RolePermissions`, `backend/prisma/schema/role-type.prisma`) pose le socle permettant à plusieurs `ActorType` (`ActorType.roleTypeId`, `onDelete: Restrict`) de partager une même définition d'habilitations applicatives, tout en autorisant l'existence de rôles libres (`actorTypesCount = 0`). La consultation de la liste et du détail des rôles (`GET /role-types`, `GET /role-types/:id`) ainsi que la création d'un rôle initialisé sans aucun droit activé (`POST /role-types`) sont réservées aux administrateurs globaux (`GlobalAdminManage`). Le calcul de couche 3 utilise les `RolePermissions` du rôle associé (#3482), pour les affectations individuelles et les groupes. La même résolution alimente la garde API et les droits renvoyés à l'interface. Un rôle sans matrice ne donne aucun droit. Les types historiques sans rôle conservent provisoirement `AppPermissions` ; le type par défaut suit la même règle. Les contrôles de périmètre, de session rétrogradée, d'impersonation et de délégation restent prioritaires. La reprise iso-droits est portée par #3484.

## 6. Scope administratif (périmètre organisationnel)

Le champ `User.scopeOrganizationId` (`backend/prisma/schema/users.prisma:16-18`) restreint l'administration d'un utilisateur à une **branche de l'arbre organisationnel**. Le mécanisme s'appuie sur les **chemins matérialisés** (`Organization.path`).

### 6.1. Effet sur les permissions applicatives

Dans `getUserRolePermissions` (`check-permissions.service.ts:85-126`) :

- **Sans scope** (`scopeOrganization.path` absent) → l'utilisateur est traité comme administrateur global et obtient toutes les permissions applicatives de son rôle.
- **Avec scope** → les permissions de rôle ne sont projetées sur l'application que si celle-ci relève du périmètre, c'est-à-dire :
  - s'il existe un acteur de l'application dont l'organisation est **dans le périmètre**, **ou**
  - si l'application a une `businessDivision` dont l'une des organisations rattachées (`BusinessDivision.organizations`) est dans le périmètre (`hasBusinessDivisionScope`).
  - Sinon, **aucune** permission de rôle applicative n'est accordée (`return []`).

« Dans le périmètre » a une définition unique depuis #2370 (`organizationWithinScope`, `backend/src/common/utils/organization-scope.utils.ts`) : le `path` de l'organisation est **égal** au chemin de scope ou en est un **descendant à une frontière de segment** (`scope + "/"`), sans tenir compte de la casse. Un simple préfixe ne suffit pas (`/SG` ne couvre ni `/SGAMI` ni `/AUTRE/SG-BIS`), et un `contains` est proscrit.

### 6.2. Effet sur l'administration des utilisateurs

`ScopedPermissionService` (`backend/src/user/scope-permission/scoped-permission.service.ts`) applique le périmètre lors de la modification d'un utilisateur :

- Toute action d'administration d'un utilisateur (édition des droits, blocage, impersonation, périmètre d'un compte de service) exige le **rôle** `ADMIN` (`assertIsAdministrator`, #2498) : la permission `AdminPanelManage`, si elle avait été déléguée en base, ne suffit pas — un contributeur délégué sans périmètre se comportait auparavant en super-administrateur. Depuis #1985, ce même verrou refuse d'abord toute session **rétrogradée** (`authLevel.downgraded`, 403 `stepDown`), cf. [§1.4](#14-niveau-dauthentification--carte-agent-ou-double-authentification-1985).
- Un requestor `ADMIN` **sans scope** est super-administrateur : aucun contrôle de périmètre.
- Sinon, toute cible et toute organisation manipulée doivent être **dans le périmètre** au sens de §6.1 (`assertWithinScope` : égalité ou descendant à une frontière de segment). Une cible **sans organisation** n'est dans le périmètre de personne (#2371).
- Aucun verrou dédié n'interdit à un administrateur de modifier son **propre** rôle ou son **propre** périmètre : ces champs suivent exactement les mêmes règles que pour un tiers. Un admin global peut donc changer son propre rôle librement (`assertNoPrivilegeEscalation` ne bloque que la **promotion** vers `ADMIN` d'une cible qui ne l'est pas déjà). Un admin **scopé** qui retire son propre périmètre reste bloqué, mais pour la même raison que pour un tiers : `assertScopeOrganizationAction` réserve toute suppression de périmètre à un administrateur global. Pour `additionalPermissions` (#2608), bornées à la liste fermée `DELEGABLE_PERMISSIONS` et donc sans risque d'escalade, un **admin global** peut se les accorder ou se les retirer lui-même ; un admin **scopé** reste bloqué sur ce champ pour lui comme pour un tiers, `assertNoPrivilegeEscalation` réservant toute modification d'`additionalPermissions` à un administrateur global (#2371).
- Les permissions déléguables (couche 2) forment une liste fermée (`DELEGABLE_PERMISSIONS`, #2498) : `CreateApplication`, `CreateGlobalReport`, `DataExport`, `MDITList`, `QualityCampaignManage`, `MditCampaignManage`, `TechnologyList`.
- Règle dédiée : **seul un administrateur global peut supprimer le périmètre d'un utilisateur** (`assertScopeOrganizationAction`, action `REMOVE` → exception), et seul un administrateur global peut attribuer le rôle `ADMIN`.

Dans **Gestion des utilisateurs → Modifier**, un administrateur local voit les capacités supplémentaires en lecture seule. Le formulaire grise le rôle **Administrateur** lorsque l’utilisateur ne le possède pas déjà. Le sélecteur de périmètre indique la restriction et permet de conserver la valeur actuelle ou de choisir une organisation dans le périmètre de l’administrateur.

### 6.3. Effet sur l'impersonation

La même règle de périmètre s'applique à l'impersonation (#2217, `assertCanImpersonate`) : un admin scopé ne peut se faire passer que pour un utilisateur dont l'organisation est dans son périmètre ; un utilisateur **sans organisation n'est pas impersonnable** par un admin scopé (#2371), comme pour l'édition. Le rôle `ADMIN` est exigé (#2505), et le contrôle est appliqué à **deux niveaux** :

- `UserService.startImpersonation` (endpoint `POST /users/:id/impersonate`) ;
- `AuthMiddleware.resolveImpersonatedUser` — indispensable car c'est le middleware qui applique l'identité à chaque requête via le header `x-impersonate-user-id`, qui peut être posé sans passer par l'endpoint.

Côté interface, le bouton « Se connecter en tant que » n'est pas proposé hors périmètre (`UserActions.vue`, `canImpersonate`, alignée sur `canEditUser`).

Depuis #2925, les deux entrées refusent également une cible dont les permissions globales (rôle et permissions additionnelles) dépassent celles de l'administrateur de périmètre, ainsi qu'un périmètre cible explicite plus large ou extérieur. Un périmètre renseigné mais non résolu est refusé. Cela interdit notamment de récupérer les capacités d'un administrateur global simplement rattaché à une organisation du périmètre.

Une cible ordinaire sans périmètre explicite reste impersonnable : la session reçoit alors le périmètre de l'administrateur réel. Si la cible possède un périmètre descendant, la session conserve ce périmètre plus étroit. À chaque application demandée, `CheckPermissions` intersecte les droits effectifs des deux identités, y compris les droits issus des acteurs, des groupes et du type d'acteur par défaut. Un rôle ou un acteur de la cible ne peut ainsi ouvrir une écriture que l'administrateur réel ne possède pas. Ce plafond interne n'est pas sérialisé dans les réponses JSON et ne modifie aucun rôle ou périmètre en base.

La création et la régénération de jetons sont refusées dans une session ainsi plafonnée : un secret durable pourrait être réutilisé sans le contexte d'impersonation. L'administrateur global conserve son parcours existant. Les identités cible et réelle restent distinctes dans les journaux d'impersonation et les traces métier.

En mode `enforce` du niveau d'authentification (#1985, [§1.4](#14-niveau-dauthentification--carte-agent-ou-double-authentification-1985)), l'impersonation exige en outre une **session forte** : le middleware refuse le header `x-impersonate-user-id` d'une session rétrogradée par un 403 `strongAuthRequired` et clôt la session `ImpersonationLog` ouverte.

### 6.4. Effet sur les onglets d'administration

Depuis #2446, le panneau d'administration distingue deux familles d'objets :

- ceux qui **se découpent par périmètre** — utilisateurs et acteurs — restent ouverts à
  `AdminPanelManage`, la liste comme les écritures étant filtrées par le périmètre du requêteur
  (`UserService.findAll` #2370, `ActorService.scopeFilter`/`assertWithinScope` #2446) ;
- ceux qui sont **transverses** — tags, sources, tokens, batchs (import Excel, synchronisations
  MAIA, recalcul de qualité), matrice des permissions, options d'hébergement, directions métier,
  journal des actions, historique des e-mails, historique global des modifications, revue
  datasteward — exigent `GlobalAdminManage`, que seul un administrateur **sans périmètre** possède.
  Aucune organisation ne les porte : aucun périmètre ne peut les découper.

Les **campagnes** (mise en qualité comme dette IT) suivent une logique à part, PAS via
`GlobalAdminManage` : chacune a sa propre capacité dédiée (`QualityCampaignManage`,
`MditCampaignManage`, #2608), délégable indépendamment (couche 2) à n'importe quel utilisateur —
administrateur de périmètre, administrateur global ou non-admin. Ni l'une ni l'autre n'est jamais
accordée par défaut, y compris à un administrateur global : « seuls les utilisateurs ayant accès à
la capacité gestion des campagnes peuvent gérer les campagnes ».

Côté interface, `AdminPage.vue` filtre chaque onglet sur ces mêmes permissions (défaut :
`GlobalAdminManage`) et masque toute tuile thématique dont aucun onglet n'est accessible — même
règle pour les trois tuiles, sans cas particulier : un administrateur de périmètre qui n'a ni
`QualityCampaignManage` ni `MditCampaignManage` ne voit pas la tuile « Campagnes », comme il ne
voit déjà pas la tuile « Gestion ». La description de la tuile n'énumère, sinon, que les onglets
réellement ouverts.

Depuis #2800, les écritures `/organizations` (POST/PATCH/DELETE) et la gestion des références
MAIA exigent `GlobalAdminManage`, comme l'onglet « Gestion des organisations ». Les contributeurs
et administrateurs de périmètre sont refusés (403), même s'ils portent une ancienne délégation
`OrganizationManage`. La lecture des organisations reste accessible aux utilisateurs authentifiés.
Un chemin vide, composé uniquement d'espaces ou nul est refusé à la création et à la modification
(400). La suppression d'une organisation servant de périmètre à des utilisateurs est refusée (409),
y compris en suppression forcée : un administrateur global doit d'abord réaffecter explicitement
ces périmètres pour éviter que la suppression de la relation ne leur accorde des droits globaux.

## 7. Mise en œuvre côté code

### 7.1. Backend — garde et décorateur

La protection d'un endpoint repose sur deux éléments, posés **sur le handler** :

```ts
@UseGuards(PermissionGuard)
@RequiredPermissions([Permission.AppWrite, Permission.AppWritePriority])
```

- `@RequiredPermissions([...])` (`backend/src/common/decorators/required-permissions.decorator.ts`) attache les permissions requises en métadonnée.
- `PermissionGuard` (`backend/src/common/guards/permission.guard.ts`) lit cette métadonnée, récupère `request.user` (posé par l'`AuthMiddleware`) et le **paramètre de route `applicationId`**, puis délègue à `CheckPermissions.can(required, user, applicationId)`.

> **Contrainte importante.** Pour que la **couche 3** (permissions par application) soit prise en compte, le paramètre de route contextuel **doit s'appeler `applicationId`** : le guard lit exactement `request.params.applicationId` (`permission.guard.ts:28`). Un paramètre nommé autrement n'activera que les couches 1 et 2.

La sémantique reste **OU** : la liste passée à `@RequiredPermissions` représente des alternatives, l'accès est accordé dès qu'une seule est satisfaite.

### 7.2. Exposition au frontend — `my-perms`

Le frontend connaît les droits de l'utilisateur **sur une application** via `GET /applications/:applicationId/my-perms` (`backend/src/applications/application.controller.ts:151-176`). L'endpoint est lui-même protégé par `@RequiredPermissions([Permission.AppRead])` ; son handler résout **explicitement** les permissions applicatives (couche 3) via `CheckPermissions.resolveAppPermissions(applicationId, requestor)` (#2510) — le même point d'entrée que la garde, qui ne dépend plus d'un effet de bord (`requestor.appPerms`) du passage dans `PermissionGuard`.

Côté Vue, `hasFullReadAppPermissions(myPerms)` (`frontend/src/models/Application.ts`) compare ces droits à `FULL_READ_APP_PERMISSIONS` (miroir des permissions de lecture accordées par défaut par un rôle, `role-to-permissions.ts`) pour déterminer si l'utilisateur a une lecture **complète** de la fiche ou seulement partielle (cas typique : admin scopé hors périmètre de l'application, cf. §7.4).

### 7.3. Frontend — `userStore.hasPermissions`

Le contrôle d'affichage côté Vue est centralisé dans `frontend/src/stores/userStore.ts`. La fonction `hasPermissions(permissions, userApplicationPerms?)` reproduit fidèlement la logique backend (`userStore.ts:79-87`) :

```ts
const userPermissions = new Set([
  ...(user.value?.permissions ?? []),
  ...(user.value?.additionalPermissions ?? []),
  ...Array.from(userApplicationPerms ?? []),
]);
return Array.from(userPermissions).some((p) => permissions.includes(p));
```

Les composants passent en second argument les permissions applicatives obtenues via `my-perms` pour affiner l'affichage par application. Ce contrôle frontend est purement ergonomique : l'autorisation **réelle** est toujours appliquée côté backend par le `PermissionGuard`.

**Niveau d'authentification (#1985).** Le store déduit le refus de la réponse `403 strongAuthRequired` du backend et invalide le profil, les requêtes de session en cours et l'impersonation. `App.vue` ne monte aucune vue du référentiel tant que `/users/me` n'a pas réussi pour la session courante. Recherche, navigation, profil, cloche et aperçu des notifications sont retirés en cas de refus ; le polling des notifications s'arrête. Le composant `WeakAuthBanner.vue` sert désormais d'écran de reconnexion dans le contenu principal. Le bouton appelle `signinStrong()` avec `prompt=login` et les paramètres éventuellement servis par `/config`. Si la reconnexion reste faible, l'écran propose une déconnexion SSO complète ; cette bascule survit au rechargement. Un refus associé à un ancien jeton ne bloque pas la nouvelle session. Le navigateur ne lit jamais les claims OIDC pour décider du niveau.

### 7.4. Contact admin quand l'accès est partiel — `contact-admin` (#2593)

Quand `hasFullReadAppPermissions` renvoie `false`, `ApplicationPage.vue` affiche une alerte et interroge `GET /applications/:applicationId/contact-admin` (même garde `AppRead`, `application.controller.ts:179-201`) pour proposer un lien `mailto:` vers l'administrateur le plus pertinent à contacter. `ApplicationService.getContactAdmin` déduit les organisations de l'application puis délègue à `ContactAdminService.resolveByOrganizationPaths` (`backend/src/common/service/contact-admin.service.ts`), qui résout, dans l'ordre :

1. **Admin local le plus proche** dont le `scopeOrganization.path` couvre l'organisation d'au moins un acteur ou d'une direction métier de l'application : pour une organisation `A/B/C`, un admin scopé `A/B/C`, sinon `A/B`, sinon `A` ; à proximité égale, le plus récent (`User.lastPermissionChangeAt` desc, nulls en dernier). Le périmètre de l'application (qui n'a pas de scope propre) est déduit de ses `Actor.organizationId` et de ses `BusinessDivision.organizations` ; la couverture suit `isPathWithinScope` (`backend/src/common/utils/organization-scope.utils.ts`, §6 ci-dessus), les paths étant comparés sans `/` de bord (`/TOTO`, `TOTO` et `TOTO/` sont équivalents).
2. Sinon, l'**admin global** le plus récent (`scopeOrganizationId` `null`).
3. Sinon, une adresse **support** statique (aucun admin en base).

Cette résolution n'est déclenchée qu'à l'ouverture de la fiche application, et seulement pour les utilisateurs à accès partiel (pas sur la page de recherche/liste, qui ne calcule pas `myPerms` par ligne).

**Profil utilisateur.** La même règle sert la page « Mon profil » : `GET /users/me/contact-admin` (`user.controller.ts`, sans permission applicative, comme `GET /users/me`) la déroule à partir de l'organisation de l'utilisateur courant (aucune organisation : admin global, puis support). `UserInfoTab.vue` affiche le résultat en lien `mailto:` et masque la ligne pour un administrateur **global** seulement. Un administrateur scopé voit la ligne ; l'appelant est exclu de la résolution (`excludeUserId`), il obtient donc l'admin scopé le plus proche autre que lui, sinon l'admin global.

> Pour le détail de l'architecture backend (modules, middleware, services), se reporter à [Architecture backend](./08-architecture-backend.md).

### 7.5. Fonctionnalités en bêta

La capacité globale `BetaFeatures` autorise l'accès aux fonctionnalités inscrites dans le registre `backend/src/features/beta-features.ts`. Elle est attribuée et retirée explicitement dans les permissions supplémentaires du compte, par un administrateur global, selon les règles et la journalisation existantes. Aucun rôle ne la possède par défaut, y compris `ADMIN`. Un administrateur de périmètre ne peut pas la déléguer.

La capacité s'ajoute aux droits métier : **les deux contrôles doivent réussir**. Elle ne donne aucun droit de lecture, d'export ou d'administration à elle seule.

| Fonctionnalité            | Identifiant stable          | Droit métier conservé |
| ------------------------- | --------------------------- | --------------------- |
| Export Excel du catalogue | `catalogue-excel-export`    | `DataExport`          |
| Export HTML du catalogue  | `catalogue-html-export`     | `DataExport`          |
| Fiche produit HTML        | `product-html-export`       | `AppRead`             |
| Rapport d’import HTML     | `import-report-html-export` | `GlobalAdminManage`   |
| Fiche produit PowerPoint  | `product-powerpoint-export` | `AppRead`             |

Tous les exports HTML sont en bêta. L’export HTML du catalogue et de la fiche est contrôlé côté API avant génération. Le rapport d’import est construit dans le navigateur à partir du rapport déjà reçu ; son action vérifie la capacité avant de créer le fichier. L’export CSV du rapport et l’export Excel de la vue Technologies restent soumis à leurs droits habituels, sans capacité bêta.

**Ajouter une fonctionnalité.** Déclarer son identifiant dans `FeatureId`, l'inscrire dans `BETA_FEATURES`, ajouter `@RequiresBetaFeature(FeatureId.…)` à son endpoint en conservant son garde métier, puis utiliser `useBetaFeatures()` et le composant commun `BetaBadge` sur son action dans l'interface. Régénérer le contrat OpenAPI et le client. Le registre est publié par `GET /api/v2/config` ; l'interface n'en maintient aucune copie de production.

**Sortir une fonctionnalité de bêta.** Retirer uniquement son identifiant de `BETA_FEATURES`, en gardant l'identifiant stable et les contrôles métier. L'API cesse d'exiger `BetaFeatures` pour cet élément ; après actualisation de la configuration, l'interface l'ouvre selon ses droits habituels et retire le badge. Les autres éléments restent en bêta.

**Retirer l'accès d'un compte.** Décocher « Accéder aux fonctionnalités bêta » dans ses permissions supplémentaires. Le backend relit les droits en base à chaque requête, même avec un jeton déjà émis. Il refuse tout appel direct non autorisé avec `403`, `betaFeatureRequired: true` et l'identifiant `featureId`, avant toute génération de fichier. L'interface masque les actions après actualisation des droits et revalide les droits et le registre avant un téléchargement. Tant que la configuration n'est pas disponible, les actions concernées restent masquées.

La migration ajoute uniquement la valeur à l'énumération : aucun compte existant ne reçoit la capacité. Le compte synthétique `admin@example.com` du seed de développement/QA la reçoit explicitement pour les scénarios d'export ; cette fixture ne constitue pas une règle d'attribution en production.

### 7.6. Diagnostic des droits d'un compte (#3486)

L'onglet **Utilisateurs & droits → Diagnostic des droits**, réservé à `GlobalAdminManage`, permet de choisir un compte humain ou machine et une application. `GET /permission-diagnostics?userId=<uuid>&applicationId=<uuid>` expose le même instantané en lecture seule. Les administrateurs de périmètre et les autres profils reçoivent un 403.

Le diagnostic affiche les affectations individuelles et de groupe applicables, leur organisation, les types d'acteurs et leurs rôles fonctionnels. Chaque permission du catalogue indique la décision et toutes ses sources : rôle global, permission individuelle, projection du rôle dans le périmètre, rôle hérité d'un acteur, matrice historique ou type par défaut. Un droit accordé deux fois conserve ses deux explications ; une affectation propre à A n'apparaît pas sur B. Les acteurs sans type restent visibles et empêchent le recours au type par défaut, comme dans le moteur. Les comptes machines ne reçoivent pas de droits de leurs acteurs ni du type par défaut.

Les décisions proviennent de `CheckPermissions.effectivePermissions`. La projection et le périmètre SQL des groupes sont partagés avec le moteur ; une divergence entre les sources et son résultat produit un 409 invitant à relancer. Le diagnostic décrit le **compte enregistré**, sans simuler les restrictions propres à une session, une impersonation ou un jeton. Pour un compte bloqué, tous les accès sont indiqués refusés et les sources restent affichées comme configuration. Aucune clé Grist ni donnée de jeton n'est renvoyée.

Changer ou retaper une sélection efface immédiatement le résultat. Une réponse arrivée après un changement de sélection ou d'onglet est ignorée. L'instantané est daté et doit être relancé après une modification des habilitations. Aucun contrôle de modification des droits n'est présent dans cet écran.

## 8. Bonnes pratiques de sécurité

- **Aucun secret en clair.** Les identifiants OIDC sont injectés par variables d'environnement obligatoires (`OIDC_JWKS_URL`, `OIDC_CONFIG_URL`, `OIDC_CLIENT_ID` — `oidc.config.ts`), et le frontend récupère sa configuration auprès du backend plutôt que de l'embarquer. La gestion des secrets passe par Vault et/ou SOPS, aucun secret en dur dans le dépôt — voir [Exploitation & déploiement](./12-exploitation-deploiement.md).
- **Désactivation de la vérification JWT réservée au développement explicite.** Le démarrage refuse `DISABLE_JWT_VALIDATION=true` sauf avec `NODE_ENV=development`. Les tests qui utilisent des jetons non signés surchargent le provider dans leur module Nest de test ; ils n'activent pas cette variable.
- **Contexte HTTPS obligatoire.** Le flux OIDC navigateur exige TLS ; en HTTP, attendre des boucles 302 et des 401 intermittents.
- **Validation du jeton dans le backend.** La validation du JWT (signature via JWKS du fournisseur) est faite par l'`AuthMiddleware` du backend, seul garant de la vérification.
- **Validation stricte des entrées.** Les DTO NestJS (class-validator) et le typage Prisma encadrent les données ; conserver une validation stricte sur tout nouvel endpoint.
- **Audit.** Les changements de permissions (`UserPermissionLog`) et les connexions (`UserConnexionLog`) sont journalisés ; préserver ces traces. Depuis #2224, toute requête **mutante** est en outre journalisée dans `ActionLog` par l'`ActionLogMiddleware` (méthode, chemin, code de statut, identité effective) ; sous impersonation, l'**administrateur réel** est enregistré (`impersonatorId`) et l'action rattachée à sa session `ImpersonationLog` — on peut ainsi reconstituer tout ce qu'un admin a fait sous une identité empruntée. Les entrées `Metadata` créées sous impersonation portent elles aussi l'admin réel (`Metadata.impersonatorId`, #2226), affiché « via admin@x.fr » dans les historiques de modifications du front. Même principe pour les signalements (`Report.impersonatorId`, #2061) : renseigné automatiquement par l'extension Prisma `report-impersonator`, affiché « via admin@x.fr » dans les listes de signalements du front. `UserPermissionLog.impersonatorId` et le champ dénormalisé `User.lastPermissionChangedByImpersonatorId` (#2061, même absence de jointure explicite que `changedById`/`lastPermissionChangedById`) couvrent de la même façon les changements de droits — un cas réel : un admin peut impersonner un _autre_ admin puis modifier les droits d'un tiers, l'identité effective (l'admin impersonné) masquant sinon l'admin réel. Le module `ActionLogModule` (`GET /action-logs`, réservé aux administrateurs globaux via `GlobalAdminManage`) expose enfin ce journal transverse dans le panneau d'administration (onglet « Journal des actions »), avec filtres combinables en intersection (période, méthode HTTP, identité effective, administrateur réel, « sous impersonation uniquement » et recherche libre) et consultation en lecture seule du détail d'une entrée (#2228) : c'est le seul historique qui couvre TOUTES les routes mutantes, y compris acteurs et utilisateurs, contrairement à `Metadata`/`Report` limités à leurs entités.
- **Respect du périmètre.** Toujours nommer `applicationId` le paramètre de route contextuel pour activer le contrôle par application, et respecter le scope organisationnel pour l'administration des utilisateurs.

---

### Récapitulatif des mécanismes confirmés

| Mécanisme                                                    | Emplacement vérifié                                                                                 |
| :----------------------------------------------------------- | :-------------------------------------------------------------------------------------------------- |
| Fusion des 3 couches + décision OU (`Set` + `.some()`)       | `backend/src/common/service/check-permissions.service.ts:36-44`                                     |
| Calcul couche 3 conditionné à `applicationId`                | `check-permissions.service.ts:25-35`                                                                |
| Canaux email / organisation de groupe                        | `check-permissions.service.ts:47-83` + `backend/src/common/service/prisma-query-builder.service.ts` |
| Rôle projeté + effet du scope sur l'app                      | `check-permissions.service.ts:85-126`                                                               |
| Mapping rôle → permissions (cumulatif)                       | `backend/src/permissions/role-to-permissions.ts`                                                    |
| Enum `Roles` (VISITOR<READER<CONTRIBUTOR<ADMIN)              | `backend/prisma/schema/users.prisma:46-52`                                                          |
| `User.additionalPermissions` + scope                         | `backend/prisma/schema/users.prisma:16-18,41`                                                       |
| Audit permissions / connexions                               | `backend/prisma/schema/user-log.prisma:2-21`                                                        |
| Enum `Permission` (globales + applicatives)                  | `backend/prisma/schema/permissions.prisma:59-105`                                                   |
| Matrice `AppPermissions` (1:1 ActorType)                     | `backend/prisma/schema/permissions.prisma:5-52`                                                     |
| `AppWritePriority` individuelle uniquement (OU sur handler)  | `permissions.prisma:11-12` + `application.controller.ts:338`                                        |
| Transformation matrice → permissions                         | `backend/src/common/utils/types.ts:38-47`                                                           |
| Garde + décorateur, param `applicationId`                    | `backend/src/common/guards/permission.guard.ts:28-29` + `required-permissions.decorator.ts`         |
| Endpoint `my-perms`                                          | `backend/src/applications/application.controller.ts:151-176` + `application.service.ts:361-369`     |
| Endpoint `contact-admin` (#2593)                             | `application.controller.ts:179-201` + `common/service/contact-admin.service.ts`                     |
| Front `userStore.hasPermissions`                             | `frontend/src/stores/userStore.ts:79-87`                                                            |
| Auth backend (JWKS, modes token/JWT, pivot email)            | `backend/src/middlewares/auth.middleware.ts:37-68`                                                  |
| Config OIDC obligatoire (générique, sans fournisseur en dur) | `backend/src/config/configs/oidc.config.ts`                                                         |
| Front OIDC (oidc-client-ts, config dynamique)                | `frontend/src/services/authentication.ts`                                                           |
| Scope administratif utilisateurs                             | `backend/src/user/scope-permission/scoped-permission.service.ts`                                    |
