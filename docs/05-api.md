# API & intégration

Cette page décrit l'API REST du **Référentiel des Applications** (RefApp), exposée par le backend NestJS : conventions transverses (préfixe, format, validation, pagination), documentation interactive Swagger, authentification, inventaire des endpoints par module et variables d'environnement du backend. Elle complète l'[architecture générale](./02-architecture.md), les [permissions et la sécurité](./06-permissions-et-securite.md), l'[architecture backend](./08-architecture-backend.md) et l'[exploitation / déploiement](./12-exploitation-deploiement.md).

## Sommaire

- [Conventions générales](#conventions-générales)
- [Documentation interactive (Swagger)](#documentation-interactive-swagger)
- [Authentification de l'API](#authentification-de-lapi)
- [Inventaire des endpoints](#inventaire-des-endpoints)
- [Variables d'environnement](#variables-denvironnement)
- [Pour aller plus loin](#pour-aller-plus-loin)

## Conventions générales

### Préfixe global

Toutes les routes de l'API sont préfixées par **`/api/v2`**. Le préfixe est posé au démarrage dans `backend/src/main.ts` :

```ts
const globalPrefix = "/api/v2";
// …
app.setGlobalPrefix(globalPrefix);
```

Les chemins indiqués dans cette page sont relatifs à ce préfixe. Par exemple, le contrôleur `applications` expose en réalité `GET /api/v2/applications`.

### Format

L'API échange en **JSON** (UTF-8). Le backend applique `helmet()` et un CORS restreint aux origines déclarées dans `ALLOWED_ORIGINS` (liste CSV), avec `credentials: true` (`backend/src/main.ts`).

### Validation stricte

La validation globale est configurée dans `backend/src/config/app-config.ts` via un `ValidationPipe` NestJS :

```ts
new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  transformOptions: { enableImplicitConversion: false },
});
```

Concrètement :

- `whitelist` retire silencieusement les propriétés non décorées dans le DTO ;
- `forbidNonWhitelisted` **rejette** (400) toute requête contenant une propriété inconnue ;
- `transform` instancie les DTO et convertit les types déclarés ; la conversion implicite est désactivée, les types de query/param doivent donc être explicitement déclarés.

### Format des erreurs

Les réponses HTTP 4xx et 5xx fournissent un code stable. RefApp traduit ce code en français.
Les consommateurs de l’API peuvent utiliser le message anglais à des fins de diagnostic.

| Champ           | Type                 | Description                                                                                        |
| --------------- | -------------------- | -------------------------------------------------------------------------------------------------- |
| `statusCode`    | `number`             | Statut HTTP, identique à celui de la réponse.                                                      |
| `code`          | `string`             | Cause métier stable, par exemple `TOKEN_EXPIRED`.                                                  |
| `params`        | `object?`            | Paramètres du message, par exemple `limit` et `count`.                                             |
| `details`       | `object[]?`          | Pour `VALIDATION_FAILED`, une entrée par contrainte avec `path`, `code` et les éventuels `params`. |
| `message`       | `string \| string[]` | Message en anglais. Tableau pour les erreurs de validation.                                        |
| `error`         | `string`             | Libellé court du statut (`Not Found`, `Conflict`…).                                                |
| `correlationId` | `string`             | Identifiant de la requête, également renvoyé en en-tête `X-Correlation-ID`.                        |
| `timestamp`     | `string`             | Date ISO 8601 de l'erreur.                                                                         |
| `path`          | `string`             | Chemin de la requête.                                                                              |

```json
{
  "statusCode": 409,
  "code": "DUPLICATE_RECORD",
  "message": "A record with the same values already exists.",
  "error": "Conflict",
  "correlationId": "1d4f2c8e-0b6a-4f51-9d0e-2a7c5b3e9f10",
  "timestamp": "2026-09-24T09:12:33.481Z",
  "path": "/api/v2/organizations"
}
```

**Corrélation avec les logs.** `correlationId` est celui posé par `RequestLoggingInterceptor` ; il
est repris de l'en-tête `X-Correlation-ID` de la requête quand l'appelant en fournit un. Citer cet
identifiant suffit à retrouver la trace complète (message d'origine et pile) dans les logs pino.

**Détails internes.** Une erreur non prévue ne fait jamais sortir son message : le client reçoit un
500 au texte générique, la cause exacte reste dans les logs. C'est la raison d'être du filtre — un
message brut y exposait auparavant des noms de tables, des chemins de fichiers ou l'erreur d'un
service tiers.

**Erreurs Prisma.** Celles qui traduisent une situation métier sont traduites en statut HTTP ; les
autres (schéma désaligné, requête invalide) restent des 500, car ce sont des anomalies :

| Code Prisma      | Statut | Sens                        |
| ---------------- | ------ | --------------------------- |
| `P2000`          | 400    | Valeur trop longue          |
| `P2001`, `P2025` | 404    | Ressource absente           |
| `P2002`          | 409    | Violation d'unicité         |
| `P2003`          | 409    | Contrainte de clé étrangère |
| `P2011`          | 400    | Champ obligatoire absent    |
| `P2014`          | 409    | Relation obligatoire rompue |

Une base injoignable (`PrismaClientInitializationError`) donne un **503**.

Ce mapping est un filet de sécurité, pas la voie normale : un service qui sait nommer la cause lève
son exception explicite, avec un message utile (par exemple la suppression d'une application,
#2542). Les messages du filtre restent volontairement génériques, un nom de table renseignant un
appelant sur le schéma interne.

**Champs additionnels.** Le corps d'une exception levée par le code applicatif est conservé
intégralement, et seulement enrichi des champs d'enveloppe. Les contrats existants sont donc
inchangés — notamment le refus lié au niveau d'authentification, qui porte `strongAuthRequired`,
`authLevel` et `stepDown` (#1985), et le tableau `message` produit par la validation.

Les refus émis directement par les middlewares d’authentification et de maintenance fournissent
également le code, le statut HTTP et l’identifiant de corrélation. Le filtre global ajoute
l’horodatage et le chemin aux exceptions qu’il traite.

**Ce qui n'est pas un flux HTTP.** Deux familles de `throw new Error` subsistent volontairement
dans le backend : les vérifications de configuration au démarrage (`backend/src/config/configs/`),
qui doivent empêcher le démarrage plutôt que répondre à un client, et les erreurs par ligne des
imports Excel (`backend/src/import/processors/`), collectées dans le rapport d'import restitué à
l'utilisateur.

### Pagination

Les grosses listes (catalogue d'environ 2 700 applications) **doivent** être paginées. La pagination est implémentée par une extension Prisma (`backend/src/prisma/extensions/pagination.extension.ts`) et renvoie systématiquement la forme :

```json
{
  "results": [/* … */],
  "total": 0
}
```

Paramètres de requête associés :

| Paramètre  | Rôle                                                   | Défaut             |
| ---------- | ------------------------------------------------------ | ------------------ |
| `page`     | Index de page (base 0)                                 | `0`                |
| `pageSize` | Taille de page ; `0` ou absent désactive la pagination | `15` (plafond 100) |
| `sortBy`   | Champ de tri                                           | —                  |
| `order`    | Sens du tri (`asc` / `desc`)                           | —                  |

`GET /applications` accepte en outre des **filtres riches** de type ORM (par ex. `search`, `label`, `tag`, `actorType`, `actorEmail`, `organization`, `hostingSite`, `priorityRestart`, `missingMoa`, `missingMoe`, `missingHosting`, `myApplications`), avec suffixes `__in` / `__isNull` (par ex. `currentStatus__in`, `currentStatus__isNull`) et bornes de dates (`createdAtGte`, `createdAtLte`).

Le filtre `technologyEolStatus` accepte `eol`, `eol-soon` ou `eoas-passed` : il retient les applications
ayant au moins une technologie dans cet état. Son absence ne filtre pas les technologies. Il exige
la capacité `TechnologyList` et le même profil et périmètre que la vue Technologies. Il est conservé
dans les filtres enregistrés et appliqué à l'export Excel des résultats.

## Documentation interactive (Swagger)

La documentation OpenAPI est générée automatiquement à partir des contrôleurs et DTO décorés (`@nestjs/swagger`), dans `backend/src/swagger-config.ts`. Trois routes sont exposées (sous le préfixe global, donc `/api/v2/…`) :

| Route           | Contenu                                              |
| --------------- | ---------------------------------------------------- |
| `/swagger`      | Interface Swagger UI interactive (avec « explorer ») |
| `/swagger/json` | Document OpenAPI au format JSON                      |
| `/swagger/yaml` | Document OpenAPI au format YAML                      |

Métadonnées du document : titre « API Référentiel Applications », version « 2.0 ». Swagger UI est préconfiguré pour l'authentification OIDC (PKCE activé, `clientId` issu de la config, scopes `openid` et `profile`).

### Alimentation du client frontend

Lorsque l'option `writeYaml` est active (variable `WRITE_SWAGGER_YAML`, voir plus bas), le backend écrit le document dans `frontend/openapi/swagger.yaml`. Ce fichier sert de source unique au **client TypeScript généré** consommé par le frontend. La variable `ONLY_WRITE_SWAGGER` permet de générer le fichier puis d'arrêter le processus, ce qui est utilisé lors du build / de la régénération du client (script `gen` à la racine). Voir l'[architecture backend](./08-architecture-backend.md) et l'organisation frontend de l'[architecture générale](./02-architecture.md).

## Authentification de l'API

L'API ne possède **pas de route d'authentification dédiée** : l'authentification est déléguée à un fournisseur **OIDC standard (Authorization Code Flow), agnostique du fournisseur** (configuré via `OIDC_JWKS_URL` / `OIDC_CONFIG_URL` / `OIDC_CLIENT_ID` / `OIDC_ISSUER` / `OIDC_AUDIENCES`, voir `backend/src/config/configs/oidc.config.ts`) et appliquée par un middleware (`backend/src/middlewares/auth.middleware.ts`). En **développement**, le fournisseur OIDC est un **Keycloak local** ; en **production**, l'application s'interface avec le **fournisseur d'identité (SSO) de l'organisation** via ces mêmes variables. Deux schémas de sécurité sont déclarés globalement dans Swagger (`oauth2` puis `api_key`) :

- **JWT OIDC (Bearer)** — en-tête `Authorization: Bearer <JWT>` (flux C2B, utilisateur humain). Le jeton est vérifié **par le backend** contre le JWKS du fournisseur via `jose` (`createRemoteJWKSet` + `jwtVerify`) : émetteur et audience de ressource configurés, expiration requise, sujet et e-mail non vides. Le claim `iat` n’est pas obligatoire. L'**email** sert d'identifiant pivot. Le décodage **sans vérifier la signature ni l'expiration** exige la valeur exacte `DISABLE_JWT_VALIDATION=true` et `NODE_ENV=development` ; toute activation hors développement empêche le démarrage. Le même jeton porte, s'il est déclaré côté fournisseur, le **claim de niveau d'authentification** (#1985, variables `AUTH_LEVEL_*` ci-dessous) — à défaut, et si le repli est activé, ce claim est lu sur l'endpoint userinfo du fournisseur avec le même jeton : en mode `enforce`, toute session faible ou inconnue est refusée sur l'ensemble des routes protégées, y compris `GET /users/me`. Le backend répond **403** avec `{ statusCode: 403, strongAuthRequired: true, message, authLevel: { level, downgraded: true, reason } }`, sans profil ni données métier. Le navigateur affiche un écran de reconnexion et ne monte pas les vues du référentiel. Ce refus n'est jamais un 401, pour éviter une boucle de connexion SSO. Les tokens personnels et les tokens de service en mode machine ne portent pas de contexte SSO ; le JWT d'un appel délégué est évalué.
- **Token personnel** — en-tête `x-refapp-token` (constante `API_KEY_HEADER`, `backend/src/utils/constants.util.ts`). Le `TokenService` retrouve son propriétaire et plafonne le rôle par celui du jeton et le rôle actuel du compte. Ce canal conserve son fonctionnement sans JWT SSO.
- **Token de service pour une application tierce (#1988)** — le champ `serviceMode`, fixé à la création par un administrateur, détermine le contrat : `machine` autorise un traitement autonome avec `x-refapp-token` seul ; `delegated` exige **aussi** `Authorization: Bearer <access token utilisateur>`. En mode délégué, le compte humain doit déjà exister dans RefApp, son JWT et son niveau d'authentification sont contrôlés, puis ses droits sont intersectés avec ceux du service. Les écritures sont attribuées à l'humain. En mode machine, l'identité reste celle du compte de service, même si un en-tête `Authorization` est ajouté.

`POST /tokens` accepte `serviceMode: "machine" | "delegated"`. Le mode par défaut de l'API reste `machine` pour préserver les clients existants ; l'interface d'administration propose explicitement les deux modes et présélectionne `delegated`. `GET /tokens` et la réponse de création exposent le mode. La régénération conserve le mode ; pour le changer, un administrateur doit révoquer le token et en créer un autre. Aucun en-tête, paramètre ou JWT ne peut modifier le mode enregistré.

**Compatibilité :** la migration affecte `machine` aux tokens existants, qui continuent donc à fonctionner seuls. Les tokens utilisés pour agir au nom de personnes doivent être remplacés par des tokens `delegated` et leurs intégrations doivent transmettre le JWT de chaque utilisateur. Ajouter seulement un JWT à un ancien token machine ne le transforme pas en token délégué. Les tokens personnels conservent leur fonctionnement et ne doivent pas servir de compte partagé.

Les nouveaux tokens délégués sont volontairement incompatibles avec les versions antérieures du backend : un ancien serveur les refuse (401), même après régénération. Pendant un déploiement progressif ou un retour arrière, ils ne peuvent donc pas être acceptés comme tokens machine ; leurs appels nécessitent un serveur prenant en charge le mode délégué.

Exemple d'appel avec un token délégué :

```http
GET /api/v2/applications HTTP/1.1
x-refapp-token: <token de service en mode delegated>
Authorization: Bearer <access token de l'utilisateur>
```

Un token inconnu, expiré ou révoqué donne **401**, sans repli sur le JWT éventuellement fourni. En mode délégué, un JWT absent ou invalide ou un utilisateur inconnu donnent aussi **401**. Un compte bloqué, un niveau d'authentification insuffisant en mode `enforce`, des périmètres disjoints ou une action non autorisée donnent **403**. Les [règles de délégation](./06-permissions-et-securite.md#15-appels-via-un-système-tiers-1988) détaillent les plafonds et les restrictions sur les secrets.

La matrice des permissions et le détail du contrôle d'accès sont décrits dans [Permissions & sécurité](./06-permissions-et-securite.md). On notera l'endpoint contextuel **`GET /applications/:applicationId/my-perms`**, qui renvoie les permissions de l'utilisateur courant sur une application donnée, et **`GET /applications/:applicationId/contact-admin`**, qui renvoie l'administrateur à contacter quand ces permissions ne couvrent pas la lecture complète de la fiche (#2593).

## Inventaire des endpoints

Inventaire **par module / ressource** (résumé : verbes et chemins principaux, pas exhaustif au paramètre près). Tous les chemins sont préfixés par `/api/v2`.

### Application & supervision

| Verbe & chemin      | Rôle                               |
| ------------------- | ---------------------------------- |
| `GET /`             | Message d'accueil                  |
| `GET /config`       | Configuration exposée au frontend  |
| `GET /health-check` | Santé, version et mode maintenance |

### Applications

| Verbe & chemin                                        | Rôle                                                           |
| ----------------------------------------------------- | -------------------------------------------------------------- |
| `POST /applications`                                  | Créer une application                                          |
| `GET /applications`                                   | Lister / rechercher (paginé, filtres riches)                   |
| `GET /applications/count-by-month`                    | Comptage par mois                                              |
| `GET /applications/count-by-iq`                       | Comptage par indice qualité                                    |
| `GET /applications/:applicationId/my-perms`           | Permissions de l'utilisateur courant sur l'application         |
| `GET /applications/:applicationId/contact-admin`      | Admin à contacter si l'accès à la fiche est partiel (#2593)    |
| `GET /users/me/contact-admin`                         | Admin à contacter pour l'utilisateur courant (profil)          |
| `GET /applications/export/excel`                      | Export Excel (xlsx) — réservé admin                            |
| `POST /applications/:applicationId/export/powerpoint` | Fiche produit PowerPoint modifiable, accessible avec `AppRead` |
| `GET /applications/data-quality/update`               | Recalcul global de l'indice qualité                            |
| `GET /applications/:applicationId`                    | Détail d'une application                                       |
| `GET /applications/:applicationId/quality-summary`    | Synthèse qualité                                               |
| `PATCH /applications/:applicationId`                  | Mettre à jour                                                  |
| `DELETE /applications/:applicationId`                 | Supprimer                                                      |

### Sous-ressources d'une application (`/applications/:applicationId/...`)

| Ressource             | Verbes principaux                                                |
| --------------------- | ---------------------------------------------------------------- |
| `actors`              | `POST`, `GET`, `GET :id`, `PATCH :id`, `DELETE :id`              |
| `metadatas`           | `GET`, `GET first-last`                                          |
| `statuses`            | `POST`, `GET`, `PATCH :statusId`, `DELETE :statusId`             |
| `relations`           | `POST`, `GET`, `GET graph`, `GET :id`, `PATCH :id`, `DELETE :id` |
| `compliances`         | `POST`, `GET`, `PATCH`, `POST ecoindex/scan`                     |
| `hostings`            | `POST`, `GET`, `GET :id`, `PATCH :id`, `DELETE :id`              |
| `labels`              | `POST`, `GET`, `PATCH :id`, `DELETE :id`                         |
| `links`               | `POST`, `GET`, `PATCH :id`, `DELETE :id`                         |
| `technical-debt-info` | `POST`, `GET`                                                    |
| `rgaa-compliances`    | `GET`, `POST`, `PATCH :id`, `DELETE :id`                         |
| `reports`             | `POST`, `GET`, `GET :id`, `PATCH :id`, `DELETE :id`              |
| `technologies`        | `POST`, `GET`, `GET eol-products`, `PATCH :id`, `DELETE :id`     |

> `technologies` (#2454) : le corps de `POST` et de `PATCH :id` accepte `manualEolDate` (chaîne
> `AAAA-MM-JJ`), fin de vie saisie à la main pour les cas où endoflife.date ne peut pas répondre.
> Une date remplace la fin de vie de la ligne sans appel à endoflife.date. `null` n'a pas le même
> sens selon le verbe : sur `PATCH :id`, il efface la saisie et force le recalcul automatique ; sur
> `POST` (formulaire d'ajout, qui ne montre jamais la date d'une ligne existante), il est ignoré
> quand le couple technologie/produit existe déjà avec une date manuelle. Absent = fin de vie
> inchangée (une ligne manuelle n'est jamais recalculée implicitement, même si produit ou version
> changent). Depuis #2527, `PATCH :id` accepte un corps **partiel** (`UpdateTechnologyDto`) ;
> `technology` et `product` sont limités à 100 caractères et ne peuvent pas être vides, `docUrl`
> exige un schéma `http(s)`. La réponse expose `eolSource` (`endoflife` ou `manual`) et
> `eolStatus` (`eol`, `eol-soon`, `eoas-passed` ou `null`, calculé à la lecture), comme
> `GET /technologies/end-of-life`.

### Acteurs, types d'acteurs & types de rôles

| Verbe & chemin                                                                                                      | Rôle                                                                       |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `GET /actors/count`                                                                                                 | Comptage des acteurs                                                       |
| `POST /actorTypes` · `GET /actorTypes` · `GET /actorTypes/:id` · `PATCH /actorTypes/:id` · `DELETE /actorTypes/:id` | Gestion des types d'acteurs                                                |
| `GET /actorTypes/perms-matrix` · `PATCH /actorTypes/perms-matrix`                                                   | Consulter la matrice par type et modifier les lignes historiques sans rôle |
| `GET /actorTypes/:id/inherited-permissions`                                                                         | Consulter le rôle, la source (`role` ou `legacy`) et les droits du type    |
| `POST /actorTypes/:id/role/preview` · `PATCH /actorTypes/:id/role`                                                  | Prévisualiser puis confirmer un changement de rôle                         |
| `GET /actorTypes/perms-matrix/history`                                                                              | Consulter le journal des habilitations                                     |
| `GET /role-types` · `GET /role-types/:id`                                                                           | Lister les rôles et consulter leur détail                                  |
| `POST /role-types` · `PATCH /role-types/:id` · `DELETE /role-types/:id`                                             | Créer, modifier ou supprimer un rôle                                       |
| `GET /role-types/permissions/matrix` · `PATCH /role-types/permissions/matrix`                                       | Consulter la matrice et confirmer un lot de changements par rôle           |
| `PATCH /role-types/:id/permissions`                                                                                 | Modifier les droits partagés par les types rattachés                       |

Les routes `/role-types`, les écritures sur `/actorTypes` et la consultation des matrices, des droits hérités et du journal exigent `GlobalAdminManage`. Un administrateur de périmètre reçoit `403` sur ces routes.

#### Types de rôles

- `GET /role-types` renvoie `id`, `code`, `label`, `description`, `isSystem` et `actorTypesCount`. Le détail ajoute les types rattachés (`actorTypes`) et les 20 booléens de `permissions`, hors `AppWritePriority`. Un rôle introuvable donne `404 ROLE_TYPE_NOT_FOUND`.
- `POST /role-types` normalise le code et le libellé et initialise les droits à `false`. Les caractères du code sont comparés littéralement. Par exemple, `ROLE_1` et `ROLE-1` sont distincts. Un code déjà pris, même avec une casse différente, donne `409 DUPLICATE_ROLE_TYPE_CODE`. Le `PATCH /role-types/:id` accepte uniquement `label` et `description`. Envoyer `null` pour effacer la description.
- `GET /role-types/permissions/matrix` renvoie les rôles avec leurs droits, leurs types d’acteurs et une `revision` par ligne. Conserver cette valeur avec les données présentées à l’administrateur.
- `PATCH /role-types/permissions/matrix` reçoit un tableau `changes` non vide. Chaque élément contient un `roleTypeId` distinct, sa `revision` et les booléens `permissions` à modifier. La réponse contient les lignes actualisées. Une erreur de validation (`400`) ou un aperçu périmé (`409 ROLE_MATRIX_STALE`) annule tout le lot, journal compris. En cas de conflit, relire la matrice et demander une nouvelle confirmation avant tout nouvel envoi.
- `PATCH /role-types/:id/permissions` accepte directement les booléens à modifier, par exemple `{"ComplianceRead": true, "ComplianceWrite": true}`. Les autres valeurs sont conservées. Pour chaque domaine modifié, l’écriture exige la lecture. Toute modification du domaine `App` ou `Data` exige que sa lecture soit activée après la mise à jour. La gestion des signalements exige `ReportRead` et `ReportPost`. Une combinaison invalide donne `400`. En cas de succès, la réponse contient le détail actualisé du rôle.
- `DELETE /role-types/:id` vérifie les rattachements dans la transaction de suppression. Pour un rôle libre, la suppression du rôle et de sa matrice est journalisée (`204`). Un rôle système donne `409 ROLE_TYPE_SYSTEM`. Pour un rôle utilisé, `409 ROLE_TYPE_IN_USE` fournit les types à réaffecter dans `params.actorTypes`.

#### Rattachements et journal

`POST /actorTypes` exige un `roleTypeId` existant et ne crée aucune ligne `AppPermissions`. Pour toute association, reprendre l’identifiant tel que fourni par `GET /role-types`, y compris un identifiant [issu de la migration](./operations-migration-roles.md) préfixé par `legacy-3484-`. Le `PATCH /actorTypes/:id` générique conserve le rattachement.

1. Envoyer `roleTypeId` à `POST /actorTypes/:id/role/preview`. La réponse indique les rôles actuel et futur, les gains, les pertes, les affectations par application et la `revision`. Un rôle déjà associé donne `409 ROLE_ALREADY_ASSIGNED`.
2. Après vérification, envoyer le même `roleTypeId` et la `revision` reçue à `PATCH /actorTypes/:id/role`. Le succès renvoie `204`. En cas de `409 ROLE_REASSIGNMENT_STALE`, refaire la prévisualisation et examiner le nouvel impact avant de confirmer.

Une modification de droits hérités via `PATCH /actorTypes/perms-matrix` donne `409`. Modifier la matrice du rôle pour toucher tous les types associés, ou réaffecter uniquement le type concerné.

`GET /actorTypes/perms-matrix/history` présente les événements du plus récent au plus ancien, avec date et auteur. Quand `details` est disponible, `operation` identifie l’action et `objects[].changes[]` contient les valeurs `before` et `after`. Les anciennes entrées peuvent ne comporter qu’une description.

### Conformités, hébergements & dette technique

| Verbe & chemin                                               | Rôle                                                              |
| ------------------------------------------------------------ | ----------------------------------------------------------------- |
| `GET /compliances/count`                                     | Comptage des conformités                                          |
| `GET /hostings/count`                                        | Comptage des hébergements                                         |
| `POST /hosting-options` · `GET` · `PATCH :id` · `DELETE :id` | Options d'hébergement                                             |
| `GET /sites`                                                 | Sites d'hébergement                                               |
| `GET /technical-debts` · `GET /technical-debts/millesimes`   | Dette technique (lecture globale, `MDITList` requis depuis #2502) |

### Référentiels & catalogue de données

| Verbe & chemin                                                                        | Rôle                                 |
| ------------------------------------------------------------------------------------- | ------------------------------------ |
| `POST /tags` · `GET /tags` · `GET /tags/:id` · `PATCH /tags/:id` · `DELETE /tags/:id` | Tags                                 |
| `POST /label-sources` · `GET` · `PATCH :id` · `DELETE :id`                            | Sources de labels                    |
| `GET /metadatas` · `GET /metadatas/:id`                                               | Métadonnées (lecture globale)        |
| `GET /business-division` · `GET :id` · `POST` · `PATCH :id` · `DELETE :id`            | Divisions métier (écritures admin)   |
| `GET /data-catalog/descriptions` (+ `POST`, `PATCH :id`, `DELETE :id`)                | Descriptions du catalogue de données |
| `GET /data-catalog/applications/:applicationId` · `.../:dataApplicationId`            | Données rattachées aux applications  |

### Organisations

| Verbe & chemin                                                         | Rôle                              |
| ---------------------------------------------------------------------- | --------------------------------- |
| `POST /organizations` · `GET` · `GET :id` · `PATCH :id` · `DELETE :id` | Organisations                     |
| `POST /organization-maia-references` · `GET` · `DELETE :id`            | Références MAIA des organisations |

### Statistiques & signalements

| Verbe & chemin                        | Rôle                                 |
| ------------------------------------- | ------------------------------------ |
| `GET /stats/iq-avg/period`            | Indice qualité moyen sur une période |
| `GET /reports` · `POST` · `PATCH :id` | Signalements globaux                 |

### Utilisateurs

| Verbe & chemin                                                                             | Rôle                                                             |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| `GET /users/me` · `PATCH /users/me`                                                        | Profil de l'utilisateur courant                                  |
| `GET /users/me/contact-admin`                                                              | Administrateur à contacter (résolu par son organisation)         |
| `POST /users/me/subscribe/:appId` · `DELETE /users/me/subscribe/:appId`                    | Abonnement / désabonnement à une application                     |
| `POST /users/:id/sync-organization-from-maia` · `POST /users/sync-organizations-from-maia` | Synchronisation des organisations depuis MAIA (unitaire / batch) |
| `PATCH /users/:id`                                                                         | Mise à jour (dont permissions)                                   |
| `POST /users/:id/block` · `POST /users/:id/unblock`                                        | Bloquer / débloquer l'accès d'un utilisateur                     |
| `GET /users`                                                                               | Liste des utilisateurs                                           |

Par défaut, `GET /users` liste les comptes humains. Pour inclure les comptes techniques dans la recherche du diagnostic, utiliser `GET /users?type=human,bot` ou `GET /users?type=human&type=bot`. Une valeur de type inconnue ou vide entraîne un refus (`400`).

### Diagnostic des droits effectifs (#3486)

`GET /permission-diagnostics?userId=<uuid>&applicationId=<uuid>` exige `GlobalAdminManage`. Il renvoie le compte et l'application sélectionnés, l'horodatage, les affectations applicables avec leurs rôles, le type par défaut éventuel et toutes les permissions du catalogue (`granted`, `scope`, `sources`). Les sources distinguent rôle global, permission individuelle, projection du rôle, héritage d'acteur et droits par défaut ; plusieurs sources d'une même permission sont conservées.

Le contexte `account` décrit le compte enregistré, hors restrictions de session, d'impersonation ou de jeton. Un compte bloqué a toutes ses décisions à `false` ; ses sources décrivent seulement sa configuration. Aucun secret utilisateur n'est exposé. L'accès est en lecture seule : aucune route POST/PATCH/DELETE. Réponses : 400 pour une requête invalide, 403 sans habilitation, 404 si le compte ou l'application manque, 409 `PERMISSIONS_CHANGED` si les sources divergent du moteur pendant le calcul (relancer la consultation).

### Revue des corrélations

| Verbe & chemin                             | Rôle                                                                |
| ------------------------------------------ | ------------------------------------------------------------------- |
| `GET /correlation-suggestions`             | Suggestions de corrélation, filtrables par statut, triées par score |
| `POST /correlation-suggestions/run`        | Lance la détection (409 si une exécution est déjà en cours)         |
| `POST /correlation-suggestions/:id/accept` | Crée la relation `is_correlated_with` et clôt la suggestion         |
| `POST /correlation-suggestions/:id/reject` | Écarte la paire, qui ne sera plus proposée                          |

> Ces quatre routes exigent la permission `GlobalAdminManage` (#2446 — administration transverse, réservée aux administrateurs sans périmètre) et n'attendent aucun corps de requête.

Les chemins sont relatifs au préfixe `/api/v2`. La liste accepte `status=PENDING|ACCEPTED|REJECTED`
(sans filtre, tous les statuts), `page` (base 0), `pageSize` (15 par défaut, 0 sans pagination,
100 au maximum), `sortBy=score|createdAt|status` et `order=asc|desc`. Le tri par défaut est
`score desc` ; un champ de tri non pris en charge retombe sur `score`. La réponse contient
`results` et `total`. Chaque suggestion expose les identifiants et les libellés des deux
applications, `score`, `signals`, `status`, `createdAt`, `reviewedById` et `reviewedAt`.

Les trois `POST` renvoient `200` en cas de succès. `run` attend la fin du passage et renvoie
`{ candidateCount, createdCount, updatedCount }` : candidats avant seuil, suggestions créées
et suggestions `PENDING` rafraîchies. Il fonctionne même lorsque le cron est désactivé et
renvoie `409` si une détection est déjà en cours sur la même instance.

`accept` et `reject` renvoient la suggestion mise à jour, `404` si elle n'existe pas, ou `409`
si elle a déjà été revue. Seules les transitions depuis `PENDING` sont proposées. L'acceptation
crée la relation `is_correlated_with` et trace les deux fiches ; si cette relation existe déjà,
la revue peut être finalisée sans créer de doublon. Le rejet ne crée aucune relation.
Aucun de ces endpoints ne fusionne les fiches.

### Suivi des fins de vie

| Verbe & chemin                         | Rôle                                                                        |
| -------------------------------------- | --------------------------------------------------------------------------- |
| `GET /technologies/end-of-life`        | Technologies par application, filtrables par fin de vie                     |
| `GET /technologies/end-of-life/export` | Export Excel de toutes les applications correspondant aux filtres autorisés |

Filtres : `status` (`eol`, `eol-soon`, `eoas-passed` — les trois partitionnent la liste — ou `all` pour inclure les technologies saines),
`organization` (chemin ou sigle d'un acteur, correspondance partielle), `search` (libellé
d'application ou produit), plus la pagination usuelle (`page`, `pageSize`) et un tri limité à
`sortBy=label` (défaut) ou `sortBy=shortName`, `order=asc|desc` — pas de tri par gravité, qui
supposerait d'ordonner sur un agrégat de la relation.

L'export accepte les mêmes filtres et le même tri, dont `status=all` pour inclure les technologies
saines. Il ignore `page` et `pageSize`, exige **à la fois** `TechnologyList` et `DataExport` et conserve
le périmètre du demandeur. Chaque technologie occupe une ligne de la feuille **Technologies**,
avec son application, son produit, sa version, ses échéances et son statut calculé. Aucune
résolution externe des dates n'est déclenchée par l'export.
Seules les technologies retenues par le filtre sont restituées, triées par gravité décroissante.

Ces deux routes et le filtre `technologyEolStatus` du catalogue exigent `TechnologyList`. Les administrateurs en disposent par leur rôle.
Les lecteurs et contributeurs doivent la recevoir explicitement. Le serveur applique le périmètre
fonctionnel avant le tri, la pagination, le calcul du total et l'export. Le chemin de l'organisation
est comparé littéralement, y compris les caractères `_`, `%` et `\`. Ainsi, `POLE_1` inclut
`POLE_1/BUREAU` et exclut `POLE-1`. Les droits `TechnologyRead` sur une fiche restent indépendants.

Chaque consultation et chaque export authentifiés, y compris les refus, apparaissent dans
`GET /action-logs` pour les administrateurs globaux. Le journal conserve le rôle effectif
(`accessRole`), la capacité déléguée éventuelle (`accessPermission`) et le chemin du périmètre
(`accessScope`, nul pour une consultation globale). Les filtres de recherche ne sont pas enregistrés.

### Filtres sauvegardés

| Verbe & chemin                               | Rôle                                                                                                                                                                                                                                |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /saved-filters` · `POST` · `DELETE :id` | Filtres de recherche sauvegardés par l'utilisateur courant (upsert par nom)                                                                                                                                                         |
| `PATCH /saved-filters/:id`                   | Renomme un filtre personnel avec `{ "name": "Nouveau nom" }` sans modifier ses critères. Nom vide ou trop long : 400 ; nom déjà pris par un autre de ses filtres : 409 ; filtre absent ou appartenant à un autre utilisateur : 404. |

### Notifications in-app (#2280)

| Verbe & chemin                                                    | Rôle                                                                                     |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET /notifications`                                              | Liste paginée des notifications de l'utilisateur courant, filtre optionnel `isRead`      |
| `GET /notifications/unread-count`                                 | Nombre de notifications non lues                                                         |
| `PATCH /notifications/:id/read` · `PATCH /notifications/read-all` | Marquer une notification (ou toutes) comme lue(s)                                        |
| `POST /notifications/read-all`                                    | Marquer toutes ses notifications comme lues ; le verbe `PATCH` existant reste disponible |

Ces routes sont accessibles à tout utilisateur authentifié, sans permission métier supplémentaire. Elles utilisent exclusivement l'identité de la requête : aucun identifiant de destinataire fourni par le client ne peut élargir la liste, le compteur ou les écritures. Marquer une notification absente ou appartenant à un autre utilisateur renvoie `404`.

`GET /notifications?isRead=false` ne renvoie que les notifications non lues ; `isRead=true` ne renvoie que les lues. L'absence du filtre conserve les deux états ; une valeur autre que `true` ou `false` est refusée (`400`). Le total de pagination tient compte du filtre. Les résultats sont triés par date de création décroissante par défaut (`order=asc` pour inverser), puis par identifiant pour départager les dates identiques. `page` est un entier positif ou nul, à partir de zéro. `pageSize` est un entier compris entre 0 et 100, vaut 15 par défaut et désactive la pagination à 0. Les paramètres de pagination invalides sont refusés (`400`).

Le compteur non lu est calculé directement en base par `userId` et `isRead`, couverts par l'index `(userId, isRead, createdAt)`, sans charger les notifications. Les actions de marquage renvoient `204` et sont idempotentes : répéter une action ne modifie ni les notifications d'un autre utilisateur ni le nombre de lignes.

### Tokens (clés d'API)

| Verbe & chemin                                       | Rôle               |
| ---------------------------------------------------- | ------------------ |
| `GET /tokens` · `POST /tokens`                       | Jetons de service  |
| `GET /tokens/personal` · `POST /tokens/personal`     | Jetons personnels  |
| `POST /tokens/:id/regenerate`                        | Régénérer un jeton |
| `DELETE /tokens/:id` · `DELETE /tokens/personal/:id` | Révoquer un jeton  |

> L'export Excel des résultats de recherche utilise `GET /applications/export/excel` (`DataExport`).
> La fiche produit individuelle utilise `POST /applications/:applicationId/export/powerpoint`
> (`AppRead`, sans corps) et renvoie un fichier `.pptx` en pièce jointe. Chaque demande est
> tracée dans `ActionLog` et chaque fichier généré dans `Metadata` avec l'action `export`,
> l'utilisateur, l'application et la date. Le fichier reprend les informations générales,
> sans dette technique ni contacts ; les textes longs sont conservés dans des diapositives
> de détail. Les champs absents sont indiqués comme non renseignés.

### Journal des actions (#2224, #2228)

| Verbe & chemin     | Rôle                                                                            |
| ------------------ | ------------------------------------------------------------------------------- |
| `GET /action-logs` | Liste paginée du journal centralisé des requêtes mutantes (`GlobalAdminManage`) |

La route est réservée aux administrateurs globaux (`GlobalAdminManage`) : visiteurs, lecteurs, contributeurs et administrateurs de périmètre reçoivent `403`. Les critères optionnels `createdAtGte`, `createdAtLte` (bornes ISO 8601 inclusives), `method` (`POST`, `PATCH`, `PUT`, `DELETE`), `userEmail` (email exact insensible à la casse de l'identité effective), `impersonatorEmail` (email exact insensible à la casse de l'administrateur réel), `impersonatedOnly` (`true` pour ne retenir que les actions sous impersonation) et `search` (recherche libre sur le chemin ou l'email de l'une ou l'autre identité) se combinent en intersection (`AND`). Le `total` de pagination est évalué sur les mêmes critères, et les résultats sont ordonnés par `createdAt` décroissant puis `id` décroissant. Les valeurs invalides (méthode hors liste, booléen non reconnu, date mal formée) sont refusées (`400`).

## Variables d'environnement

Variables lues par le **backend** (`backend/src/config/configs/*.ts`, `main.ts`, middleware d'authentification, outils MAIA). Conformément aux règles de sécurité, seuls le **nom** et le **rôle** sont indiqués, jamais de valeur sensible. Le détail du déploiement figure dans [Exploitation & déploiement](./12-exploitation-deploiement.md).

### Base de données

| Nom            | Rôle                                                                           |
| -------------- | ------------------------------------------------------------------------------ |
| `DATABASE_URL` | URL de connexion PostgreSQL — **obligatoire** (échec au démarrage si absente). |

### OIDC (générique — Keycloak en dev, SSO de l'organisation en prod)

Ces variables pilotent un OIDC **agnostique du fournisseur** : Keycloak local en développement, fournisseur d'identité (SSO) de l'organisation en production.

| Nom                      | Rôle                                                                                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OIDC_JWKS_URL`          | URL du JWKS pour valider les JWT — **obligatoire**.                                                                                                                                                                                               |
| `OIDC_CONFIG_URL`        | URL `.well-known/openid-configuration`, exposée au frontend — **obligatoire**.                                                                                                                                                                    |
| `OIDC_CLIENT_ID`         | Identifiant du client OIDC, exposé au frontend — **obligatoire**.                                                                                                                                                                                 |
| `OIDC_ISSUER`            | Émetteur `iss` exact attendu — **obligatoire**, URL HTTP(S) sans identifiants, paramètres ni fragment. Aucune dérivation depuis le JWKS ni découverte au démarrage ; politique serveur non exposée au frontend.                                   |
| `OIDC_AUDIENCES`         | Audiences de ressource acceptées — **obligatoire**, liste séparée par des virgules, chaque entrée non vide après trim, doublons retirés. Aucun repli sur `OIDC_CLIENT_ID` ; une correspondance suffit. Politique serveur non exposée au frontend. |
| `DISABLE_JWT_VALIDATION` | Seule la valeur `true` désactive la vérification JWT ; exige `NODE_ENV=development` au démarrage et émet un avertissement. `false`, `0`, vide ou absent conservent la vérification.                                                               |
| `OIDC_SCOPE`             | Scopes demandés par le frontend, exposés dans `GET /config` (défaut : `openid profile email`).                                                                                                                                                    |

### Niveau d'authentification (#1985)

Aucune valeur n'est codée en dur : le nom du claim et ses valeurs sont déclarés côté fournisseur d'identité et vivent dans la configuration d'infrastructure. Voir le runbook d'activation dans [Exploitation & déploiement](./12-exploitation-deploiement.md).

| Nom                                  | Rôle                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_LEVEL_MODE`                    | `off` (défaut : aucune évaluation), `observe` (niveau journalisé et exposé, droits intacts) ou `enforce` (refus de tout accès sans authentification forte). Valeur inconnue → échec au démarrage.                                                                                                                                                                                                                                         |
| `AUTH_LEVEL_CLAIM`                   | Nom du claim de mode d'authentification sur l'access token — **obligatoire** dès que le mode n'est pas `off`.                                                                                                                                                                                                                                                                                                                             |
| `AUTH_LEVEL_STRONG_VALUES`           | Valeurs du claim valant authentification forte (CSV, insensible à la casse) — **obligatoire** dès que le mode n'est pas `off`. Un claim absent vaut faible.                                                                                                                                                                                                                                                                               |
| `AUTH_LEVEL_IDP_CLAIM`               | Nom du claim identifiant le fournisseur d'identité d'origine (optionnel).                                                                                                                                                                                                                                                                                                                                                                 |
| `AUTH_LEVEL_TRUSTED_IDPS`            | Fournisseurs fédérés dont l'identification vaut authentification forte (CSV, vide par défaut, validation RSSI).                                                                                                                                                                                                                                                                                                                           |
| `AUTH_LEVEL_REAUTH_ENABLED`          | Propose la reconnexion forte depuis le front (défaut `true`).                                                                                                                                                                                                                                                                                                                                                                             |
| `AUTH_LEVEL_REAUTH_PROMPT`           | Paramètre `prompt` de la reconnexion forte (défaut `login`).                                                                                                                                                                                                                                                                                                                                                                              |
| `AUTH_LEVEL_REAUTH_ACR_VALUES`       | Paramètre `acr_values` de la reconnexion forte (optionnel).                                                                                                                                                                                                                                                                                                                                                                               |
| `AUTH_LEVEL_REAUTH_MAX_AGE`          | Paramètre `max_age` en secondes de la reconnexion forte (optionnel).                                                                                                                                                                                                                                                                                                                                                                      |
| `AUTH_LEVEL_HELP_URL`                | Page d'aide liée depuis l'écran de reconnexion (carte agent, activation de la double authentification).                                                                                                                                                                                                                                                                                                                                   |
| `AUTH_LEVEL_REAUTH_STRATEGY`         | `prompt` (défaut : redirection avec `prompt`) ou `logout` (déconnexion complète de la session SSO puis nouvelle connexion). Le front bascule seul sur `logout` si une première tentative laisse la session faible.                                                                                                                                                                                                                        |
| `AUTH_LEVEL_USERINFO_FALLBACK`       | `true` : si le claim de mode manque sur l'access token, il est lu sur l'endpoint userinfo du fournisseur avec le même jeton : au plus un appel par jeton et par instance toutes les cinq minutes, `sub` non vide exigé dans le jeton de référence et identique dans la réponse, réponse JSON ou JWT signée (émetteur et audience obligatoires et contrôlés), seuls les claims manquants sur le jeton étant comblés. Désactivé par défaut. |
| `AUTH_LEVEL_USERINFO_URL`            | URL de l'endpoint userinfo ; à défaut, `userinfo_endpoint` du document de découverte (`OIDC_CONFIG_URL`), que le backend doit alors pouvoir joindre, comme l'endpoint annoncé.                                                                                                                                                                                                                                                            |
| `AUTH_LEVEL_USERINFO_TIMEOUT_MS`     | Délai maximal d'un appel userinfo, entre 1 et 60000 ms (défaut `2000`, retenu aussi pour une valeur invalide). Au-delà, le claim est traité comme absent.                                                                                                                                                                                                                                                                                 |
| `AUTH_LEVEL_USERINFO_HMAC_ALGORITHM` | Optionnel : `HS256`, `HS384` ou `HS512`, imposé côté serveur pour les JWT userinfo. Une réponse non signée est alors refusée. Sans ce réglage, le JSON et les signatures par JWKS restent pris en charge.                                                                                                                                                                                                                                 |
| `AUTH_LEVEL_USERINFO_CLIENT_SECRET`  | Secret du client OIDC fourni par le fournisseur, requis avec l'algorithme HMAC : au moins 32/48/64 octets UTF-8 respectivement. Jamais exposé via `/config`, jamais utilisé pour valider les jetons d'accès à l'API. Voir le [guide IAP](./13-integration-iap.md).                                                                                                                                                                        |

### Messagerie (SMTP)

| Nom            | Rôle                                                        |
| -------------- | ----------------------------------------------------------- |
| `SMTP_ENABLED` | Active l'envoi d'e-mails (avec `SMTP_HOST` et `SMTP_PORT`). |
| `SMTP_HOST`    | Hôte du serveur SMTP.                                       |
| `SMTP_PORT`    | Port du serveur SMTP.                                       |
| `SMTP_SECURE`  | Active TLS (`true` / `false`).                              |
| `SMTP_FROM`    | Adresse expéditrice.                                        |

### Application & exécution

| Nom                        | Rôle                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `NODE_ENV`                 | Environnement d'exécution (`development` / `production`).                                 |
| `PORT`                     | Port d'écoute du backend.                                                                 |
| `HOST`                     | Adresse d'écoute du backend.                                                              |
| `ALLOWED_ORIGINS`          | Origines CORS autorisées (liste CSV), avec credentials.                                   |
| `LOG_LEVEL`                | Niveau de log Pino.                                                                       |
| `VERSION`                  | Version applicative exposée au frontend et au healthcheck.                                |
| `ENV_LABEL`                | Libellé d'environnement affiché côté frontend.                                            |
| `MAINTENANCE_MODE`         | Force le mode maintenance lecture seule (`true`, `1` ou `yes`).                           |
| `MAINTENANCE_CACHE_TTL_MS` | Durée de cache de la détection `pg_is_in_recovery()` en millisecondes (défaut : `30000`). |
| `FOOTER_LINKS`             | Liens de pied de page (JSON).                                                             |
| `WRITE_SWAGGER_YAML`       | Écrit `frontend/openapi/swagger.yaml` (sauf si `false`).                                  |
| `ONLY_WRITE_SWAGGER`       | Génère le Swagger puis arrête le processus (build).                                       |

### MAIA (référentiel d'organisations)

| Nom                      | Rôle                                                              |
| ------------------------ | ----------------------------------------------------------------- |
| `MOCK_MAIA_SERVICE`      | Active le mock du service MAIA (développement).                   |
| `MOCK_MAIA_ORGANIZATION` | Organisation renvoyée par le mock.                                |
| `MAIA_API_URL`           | URL de l'API MAIA réelle — requise lorsque le mock est désactivé. |

> Le pilotage de la mesure d'audience **Matomo** est porté côté frontend (`VITE_RDA_MATOMO_URL`, `VITE_RDA_MATOMO_SITE_ID` / `VITE_MATOMO_*`) et non par le backend. Les variables des services tiers de développement (Keycloak local `KC_*`, `POSTGRES_*`, `PGADMIN_*`) sont décrites dans [Exploitation & déploiement](./12-exploitation-deploiement.md).

## Pour aller plus loin

- [Architecture générale](./02-architecture.md) — composants, monorepo, chaîne OIDC.
- [Architecture backend](./08-architecture-backend.md) — modules NestJS, génération du client.
- [Permissions & sécurité](./06-permissions-et-securite.md) — rôles, matrice de permissions, `my-perms`.
- [Exploitation & déploiement](./12-exploitation-deploiement.md) — topologie de prod, configuration d'environnement.

`PATCH /role-types/:id` (#3476) accepte uniquement `label` et `description` (chaîne vide ou `null` pour effacer la description). Le code, les permissions et les rattachements restent inchangés. La modification et sa trace `Metadata` (auteur, date, identifiant du rôle, valeurs avant/après) sont atomiques. Une requête sans changement ne crée pas de trace supplémentaire.
