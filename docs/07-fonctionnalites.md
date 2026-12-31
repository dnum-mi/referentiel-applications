# Fonctionnalités produit

Cette page décrit les **fonctionnalités métier** du Référentiel des Applications (RefApp), l'outil de la DNUM du ministère de l'Intérieur qui centralise la connaissance des applications numériques du MI. Chaque fonctionnalité est présentée selon le même schéma : **ce qu'elle fait**, **où elle se trouve dans le code** (vue front, composant, module ou endpoint back) et, lorsque c'est pertinent, **la permission requise** (voir [Permissions et sécurité](./06-permissions-et-securite.md)).

Le présent document a été rédigé en confrontant la vue produit aux sources réelles : les vues `frontend/src/views/`, les composants `frontend/src/components/` et les modules `backend/src/`. Les éléments de structure de données sont détaillés dans [Modèle de données](./04-modele-de-donnees.md), l'organisation du front dans [Architecture frontend](./09-architecture-frontend.md) et l'accessibilité dans [Accessibilité RGAA](./10-accessibilite-rgaa.md).

> **Convention de permissions.** Les rôles sont cumulatifs (Visiteur ⊂ Lecteur ⊂ Contributeur ⊂ Administrateur). Une action est autorisée si la permission requise est présente dans l'**une** des trois couches (rôle global, permissions individuelles, permissions par type d'acteur sur l'application). Le détail figure dans [Permissions et sécurité](./06-permissions-et-securite.md).

## Sommaire

- [1. Catalogue et recherche d'applications](#1-catalogue-et-recherche-dapplications)
- [2. Fiche application](#2-fiche-application)
  - [2.1 Informations générales](#21-informations-générales)
  - [2.2 Acteurs](#22-acteurs)
  - [2.3 Cycle de vie et statuts](#23-cycle-de-vie-et-statuts)
  - [2.4 Hébergement](#24-hébergement)
  - [2.5 Conformités](#25-conformités)
  - [2.6 Relations entre applications](#26-relations-entre-applications)
  - [2.7 Liens externes](#27-liens-externes)
  - [2.8 Sources de données](#28-sources-de-données)
- [3. Indice de Qualité (IQ)](#3-indice-de-qualité-iq)
  - [3.1 Campagnes de mise en qualité](#31-campagnes-de-mise-en-qualité)
- [4. Signalements](#4-signalements)
- [5. Abonnements et notifications](#5-abonnements-et-notifications)
- [6. Historique global des modifications](#6-historique-global-des-modifications)
- [7. Tableaux de bord](#7-tableaux-de-bord)
  - [7.1 Qualité générale](#71-qualité-générale)
  - [7.2 Dette technique (Time)](#72-dette-technique-time)
  - [7.3 Suivi des fins de vie et inventaire des technologies](#73-suivi-des-fins-de-vie-et-inventaire-des-technologies)
- [8. Export Excel](#8-export-excel)
- [9. Administration](#9-administration)
- [10. Niveau d'authentification : carte agent ou double authentification](#10-niveau-dauthentification--carte-agent-ou-double-authentification)
- [11. Récapitulatif des fonctionnalités et permissions](#11-récapitulatif-des-fonctionnalités-et-permissions)

## 1. Catalogue et recherche d'applications

**Ce que ça fait.** Tout utilisateur connecté recherche, filtre et consulte la liste des applications du ministère, sous forme de **tableau** ou de **cartes**. L'indice de qualité moyen des applications filtrées est affiché en temps réel, et les colonnes du tableau sont personnalisables.

**Filtres disponibles.** La recherche s'appuie sur un endpoint unifié paginé et trié. Les critères vérifiés dans le DTO de recherche sont notamment :

- **texte** : recherche globale (`search`), par label, par nom court (`shortName`) ;
- **classification** : tags, type d'application, priorité de redémarrage (`priorityRestart`) ;
- **acteurs** : type d'acteur (`actorType`), email d'acteur, absence de MOA / MOE (`missingMoa`, `missingMoe`), filtre « Mes applications » (`myApplications`), filtre « abonné » (`subscribersEmail`) ;
- **organisation** et **direction métier MOA** ;
- **hébergement** : recherche libre, site, plateforme, fournisseur, bâtiment, salle, absence d'hébergement (`missingHosting`) ;
- **statut** : un ou plusieurs statuts courants, absence de statut ;
- **conformités** : présence sur les axes `dima`, `pdma`, `homologation`, `rgaa`, `dsfr`, `rgpd` ;
- **relations** typées (`is_part_of`, `in_replacement_of`, `is_service_user_of`, `is_data_user_of`, `use_sso_of`, `is_correlated_with`) en mode `INCLUDE` / `EXCLUDE` / `NEUTRAL`, et filtrage par application liée — la corrélation étant symétrique, les deux directions sont considérées ;
- **indice de qualité** : bornes minimale et maximale (`iqGte`, `iqLte`) ;
- **liens** externes (`link`).

**Recherche par technologie.** La recherche plein texte (`q`) et les suggestions du bandeau (`qPrefix`) incluent les produits de la stack technique, même sans version renseignée. Par exemple, `PostgreSQL 15` retrouve une fiche utilisant PostgreSQL 15, 15.5 ou 15.5.2, sans faire correspondre sa version 150 ou 1.5. La saisie `15.5` correspond aux versions 15.5 et 15.5.x, sans inclure 15.50. Les noms ponctués comme `Node.js` sont également recherchables. L'index est actualisé peu après l'ajout, la modification ou la suppression d'une technologie.

La recherche reste globale : tous les mots doivent être présents sur la fiche, mais peuvent provenir de champs ou de lignes de technologies différents. Elle ne remplace pas un filtre portant sur un couple produit/version précis. Les noms d'applications gardent leur autocomplétion habituelle : `Budget 20` peut retrouver `Budget 2026`.

**Où c'est dans le code.**

- Front : `frontend/src/views/ApplicationSearchPage.vue` ; vues `ApplicationTableView.vue`, `ApplicationCardView.vue` ; personnalisation `ColumnCustomization.vue` ; barre d'actions `ApplicationSearchActions.vue`.
- Filtres : `frontend/src/components/search/` (`FiltersPanel.vue`, `SidebarFilter.vue`, `ActorFilter.vue`, `ComplianceFilter.vue`, `HostingFilter.vue`, `QualityFilter.vue`, `RelationFilter.vue`, `StatusFilter.vue`, `PriorityRestartFilter.vue`, `DataFilter.vue`, `ApplicationFilter.vue`, `SearchHeader.vue`).
- Back : `GET /applications` (recherche unifiée), `backend/src/applications/dto/search-application.dto.ts`, `backend/src/applications/application.service.ts` (`search`).

**Permission.** `AppList` + `AppRead` (socle Visiteur).

**Mes applications.** Filtre désactivé, un administrateur de périmètre retrouve son catalogue habituel, y compris les applications hors périmètre que ses droits et les autres critères lui permettent de lister. Le filtre ne donne aucun droit supplémentaire sur les données des fiches.

Filtre activé, le catalogue et la vue TIME tiennent compte du rôle effectif de la session.

| Profil                         | Applications retenues                                                                                                                                      |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Utilisateur non administrateur | Fiches où son adresse e-mail figure parmi les acteurs ou dont un acteur de groupe représente son organisation ou une organisation parente.                 |
| Administrateur de périmètre    | Applications qu’il administre ou auxquelles il est affecté à titre individuel ou via un groupe, même hors périmètre. Chaque fiche apparaît une seule fois. |
| Administrateur global          | Toutes les fiches accessibles.                                                                                                                             |

Une application relève du périmètre administratif si un acteur, même avec « Rattaché(e) » à « Non », ou une direction métier la relie à l’organisation administrée ou à l’une de ses organisations filles. La recherche, le tri et les autres filtres restent actifs. En cas de délégation ou d’impersonation, les restrictions de visibilité restent applicables.

Tous les profils disposent d’une icône « ? » à côté de **Mes applications** et de **Mes abonnements**. Elle ouvre une aide sans modifier les filtres. La première explique la sélection selon le rôle, la seconde rappelle que le filtre affiche uniquement les applications auxquelles l’utilisateur est abonné.

**Filtres sauvegardés.** Chaque utilisateur peut sauvegarder sa combinaison de filtres courante sous un nom, pour la réappliquer plus tard sans ressaisir chaque critère. Sauvegarder sous un nom déjà utilisé remplace le filtre existant (upsert). Le renommage est une action distincte : il conserve les critères enregistrés et la recherche en cours. Le nom, après suppression des espaces en début et fin, doit contenir entre 1 et 100 caractères ; un nom pris par un autre filtre du même utilisateur est refusé sans écrasement. Conserver le nom actuel est accepté. En cas d'échec, le dialogue conserve la saisie pour permettre un nouvel essai. Les filtres sont personnels : un utilisateur ne voit, ne renomme et ne supprime que les siens.

- Front : `frontend/src/components/search/SavedFiltersPanel.vue` (intégré dans `SidebarFilter.vue`), store `frontend/src/stores/savedFilterStore.ts`.
- Back : `GET/POST /saved-filters`, `PATCH /saved-filters/:id` (corps `{ "name": "Nouveau nom" }` uniquement), `DELETE /saved-filters/:id` (`backend/src/saved-filter/`) ; modèle `SavedFilter` (`backend/prisma/schema/users.prisma`), unique par `(userId, name)`.
- **Permission.** Aucune permission dédiée : accessible à tout utilisateur authentifié, scopé à son propre `userId`.

## 2. Fiche application

La fiche regroupe toutes les informations d'une application sous forme d'onglets. La page de fiche (`ApplicationPage.vue`) délègue au composant `ApplicationOverview.vue`, qui assemble les onglets suivants : **Informations générales**, **Sources de données**, **Liens**, **Conformités**, **Acteurs**, **Technologies**, **Relations**, **Statuts**, **Signalements**, **Modifications** (historique) et **Qualité**. L'affichage de chaque onglet dépend des droits renvoyés par `GET /applications/:applicationId/my-perms`.

La création d'une fiche se fait via `CreateApplicationPage.vue` (`POST /applications`, permission `CreateApplication`). La modification passe par `PATCH /applications/:applicationId` (permissions `AppWrite` ou `AppWritePriority`).

**Accès incomplet — alerte et contact admin (#2593).** Quand l'utilisateur n'a pas la lecture complète de la fiche (typiquement un admin scopé hors périmètre de l'application), `ApplicationPage.vue` affiche une alerte d'avertissement (fermable pour la session) l'invitant à s'ajouter comme acteur ou à contacter un administrateur, avec un lien `mailto:` résolu via `GET /applications/:applicationId/contact-admin`. Logique de résolution (admin local du périmètre le plus proche → admin global → adresse support statique) détaillée dans [Permissions & sécurité](./06-permissions-et-securite.md), §7.4.

### 2.1 Informations générales

**Ce que ça fait.** Centralise le nom, le nom court (`shortName`), la description (Markdown), le logo, les noms alternatifs (labels), le **type d'application**, les **populations cibles**, les finalités, la **direction métier propriétaire** et la **priorité de redémarrage**. Les dates de création et de dernière modification sont également visibles.

- **Types d'application** (enum `ApplicationType`) : application métier, service socle, intranet citoyen, intranet agent, hub de données.
- **Priorité de redémarrage** (enum `priorityRestart`) : **R0** (immédiat H24), **R1** (dès rétablissement du socle), **R1\*** (`R1_STAR`, selon période d'activité — R1 en activité, R3 en sommeil), **R2** (dès que possible), **R3** (quand le plus urgent est réalisé).

**Où c'est dans le code.** `frontend/src/components/InformationsGenerales.vue` (onglet `tab-infos`) ; édition des noms alternatifs via les composants `label/` ; enum côté schéma `backend/prisma/schema/applications.prisma`.

**Permission.** Lecture : `AppRead`. Écriture des champs : `AppWrite`. La priorité de redémarrage est protégée séparément par `AppWritePriority` (un acteur peut donc modifier la fiche sans toucher à ce champ sensible, ou inversement).

### 2.2 Acteurs

**Ce que ça fait.** Liste les responsables de l'application avec leur rôle (MOA, MOE, TMA, RSSI, responsable d'exploitation, responsable hébergement, Product Owner, DPO, etc.). Chaque acteur est soit une **personne physique** (email, prénom/nom), soit un **groupe** rattaché à une organisation. Les acteurs peuvent être partagés entre applications.

**Où c'est dans le code.** Onglet `tab-actors` → `frontend/src/components/actor/ActorTab.vue` ; composant `ActorActions.vue` ; module back `backend/src/actor/`. Les types d'acteurs sont gérés dans `backend/src/actorType/`.

**Permission.** Lecture : `ActorRead`. Écriture : `ActorWrite`. Le fait d'être acteur d'une application peut conférer des droits contextuels supplémentaires (couche 3, voir [Permissions et sécurité](./06-permissions-et-securite.md)).

### 2.3 Cycle de vie et statuts

**Ce que ça fait.** Trace l'historique des changements d'état. Les statuts (enum `Status`) sont : en construction, à valider, POC, MVP en production, en production, en cours de décommissionnement, décommissionnée, supprimée. Chaque entrée peut porter une date et un numéro de version, ce qui constitue l'historique du cycle de vie.

**Où c'est dans le code.** Onglet `tab-statuses` → `frontend/src/components/StatusTab.vue` ; module back `backend/src/statuses/`.

**Permission.** Lecture : `AppRead`. Écriture : `AppWrite`.

### 2.4 Hébergement

**Ce que ça fait.** Déclare un ou plusieurs hébergements en sélectionnant prestataire, plateforme, site physique et bâtiment/salle dans un référentiel d'options préétabli, avec un indicateur actif/inactif.

**Où c'est dans le code.** Composants `frontend/src/components/hosting/` ; modules back `backend/src/hostings/` (instances) et `backend/src/hosting-option/` (référentiel d'options mutualisées).

**Permission.** Lecture : `HostingRead`. Écriture : `HostingWrite`.

### 2.5 Conformités

**Ce que ça fait.** Regroupe l'état de conformité sur **six axes** renseignés indépendamment :

- **DIMA** (durée d'interruption maximale admissible) : durée de tolérance, impact métier, plan de reprise, solutions de secours ;
- **PDMA** (perte de données maximale admissible) : fréquence et méthode de sauvegarde, types de données, stockage, durée de conservation ;
- **Homologation SSI** : statut (homologuée / en cours / dispensée), date de fin, résultat du dernier test ;
- **RGPD** : réalisation d'une AIPD, DPO référent ;
- **DSFR** : implémentation du Design System de l'État et version ;
- **EcoIndex** : score environnemental (émissions CO₂, consommation d'eau), URL de mesure.

**Source de référence DIMA/PDMA.** Les valeurs DIMA et PDMA saisies sont celles du **dossier d'homologation** de l'application, et non la valeur exprimée par le métier ni celle négociée entre MOA, MOE et hébergeur (règle confirmée par le BSCO, SDAN, septembre 2026). La consigne de saisie figure dans le [Guide utilisateur](./guide-utilisateur.md).

Un onglet dédié **RGAA** (accessibilité) permet d'enregistrer plusieurs audits (score, URL de déclaration, date). Le détail du dispositif RGAA est traité dans [Accessibilité RGAA](./10-accessibilite-rgaa.md).

**Où c'est dans le code.** Onglet `tab-compliances` → composants `frontend/src/components/compliances/` (`ComplianceForm.vue`, `CompliancesAccordionManager.vue`, `RgaaComplianceSection.vue`) ; modules back `backend/src/compliances/` et `backend/src/rgaa/`. Schémas `compliance.prisma` (six axes) et `rgaa-compliance.prisma` (audits RGAA, traités à part).

**Permission.** Lecture : `ComplianceRead`. Écriture : `ComplianceWrite`.

### 2.6 Relations entre applications

**Ce que ça fait.** Déclare des relations typées entre deux applications (enum `RelationType`) : « fait partie de » (`is_part_of`), « remplace » (`in_replacement_of`), « utilise le service de » (`is_service_user_of`), « utilise les données de » (`is_data_user_of`), « utilise le SSO de » (`use_sso_of`), « est corrélée à » (`is_correlated_with`). L’onglet **Relations** s’ouvre sur **Liste** pour consulter et gérer les relations directes de l’application. Sélectionner **Graphe** charge le réseau interactif et sa liste complète à la profondeur choisie.

Dans la vue **Graphe**, la touche **Tabulation** parcourt les liens des applications et **Entrée** ouvre la fiche sélectionnée. Le lien **Consulter la liste complète du graphe** mène aux mêmes applications et relations, avec la profondeur et les filtres choisis.

La corrélation (« est corrélée à ») signale un **doublon potentiel** ou un **périmètre proche** entre deux applications. Contrairement aux cinq autres types, elle est **symétrique** : elle se lit à l'identique dans les deux sens, et le libellé affiché est le même côté source et côté cible.

**Où c'est dans le code.** Onglet `tab-relations` → `frontend/src/components/RelationshipsTab.vue` ; graphe `RelationShipGraph.vue` reposant sur le composable `use-d3-graph` (rendu **D3**) ; édition `EditRelationModal.vue` ; module back `backend/src/relationship/`.

> **Écart vs vue produit.** La vue d'ensemble évoque un graphe « d3/mermaid » ; le code utilise exclusivement **D3** (`use-d3-graph`), il n'y a pas de rendu Mermaid pour ce graphe.

**Permission.** Lecture : `RelationRead`. Écriture : `RelationWrite`.

#### Détection et revue des corrélations

Le moteur (`backend/src/relationship/correlation/correlation-detection.service.ts`) propose
des paires à examiner dans l'onglet **Revue datasteward** de l'administration. Il croise
en SQL trois signaux :

- **Nom** : présélection par l'opérateur `%` de `pg_trgm`, entre libellés ou entre noms courts.
  Pour ces paires, le signal retient le maximum entre la similarité des libellés et `0.8` fois
  celle des noms courts. Pour les paires candidates uniquement par données ou acteurs, ce
  signal vaut zéro.
- **Données** : nombre de descriptions distinctes utilisées par les deux applications ou
  produites par les deux. Le signal sature à trois descriptions communes.
- **Acteurs** : nombre d'adresses e-mail distinctes communes, comparées sans tenir compte de
  la casse et en excluant les valeurs vides. Le signal sature à deux adresses communes.

Avec les valeurs par défaut, le score vaut
`0.6 × nameSimilarity + 0.25 × min(sharedDataCount / 3, 1) + 0.15 × min(sharedActorCount / 2, 1)`.
Une paire candidate atteignant **au moins `0.6`** devient une suggestion `PENDING` : des libellés
identiques suffisent à atteindre ce seuil ; des noms courts identiques seuls valent `0.48`.
Les applications marquées supprimées, les paires déjà reliées (quel que soit le type de relation)
et les paires déjà acceptées ou rejetées sont exclues.

L'administrateur global consulte le score et ses signaux, puis accepte ou rejette la suggestion.
L'acceptation crée une relation symétrique `is_correlated_with`, visible depuis les deux fiches ;
le rejet conserve la décision et empêche de reproposer la paire. **Aucune fusion automatique
de fiches n'a lieu**, y compris après acceptation. Le score aide à prioriser la revue humaine.

Le lancement manuel fonctionne indépendamment du cron, désactivé par défaut. La revue et le
lancement exigent `GlobalAdminManage`. Voir les [routes de l'API](./05-api.md#revue-des-corrélations),
le [modèle des suggestions](./04-modele-de-donnees.md#suggestions-de-corrélation) et le
[calibrage du moteur](./12-exploitation-deploiement.md#calibrer-la-détection-des-corrélations).

### 2.7 Liens externes

**Ce que ça fait.** Associe à une application plusieurs URLs catégorisées (documentation technique, supervision, URL du service principal, mesure d'audience, autres services), chacune avec une description et un type. Le lien de supervision (Snapvisu) participe au calcul de l'IQ.

**Où c'est dans le code.** Onglet `tab-links` → `frontend/src/components/LinksTab.vue` ; module back `backend/src/links/` (ressources externes, schéma `externals.prisma`).

**Permission.** Lecture : `LinkRead`. Écriture : `LinkWrite`.

### 2.8 Sources de données

**Ce que ça fait.** Associe à une application des jeux de données avec leurs métadonnées : nom, description, indication « donnée de référence », exemples de valeurs, règles de conservation, base et table, nombre de champs, volumétrie et fréquence de mise à jour.

**Où c'est dans le code.** Onglet `tab-data` → `frontend/src/components/data-application/DataApplicationTab.vue` ; module back `backend/src/data-catalog/` (schéma `data.prisma`).

**Permission.** Gestion réservée aux contributeurs et administrateurs (`AppWrite`).

### 2.9 Technologies

**Ce que ça fait.** Déclare la stack technique d'une application : une ligne par couple technologie/produit (famille, produit, version, lien documentaire). La fin de vie de chaque ligne est calculée automatiquement via endoflife.date (cf. [7.3](#73-suivi-des-fins-de-vie-et-inventaire-des-technologies)) : badges « Fin de vie », « Fin de vie proche », « Support actif terminé », et états explicites quand le calcul ne peut pas répondre (« Produit non suivi », « Non vérifiée », « Version non reconnue »).

**Saisie manuelle de la fin de vie (#2454).** Quand endoflife.date ne suit pas le produit (logiciel interne, éditeur absent du catalogue) ou est injoignable, le formulaire propose un champ « Fin de vie (saisie manuelle) ». Il n'apparaît que dans ces cas — catalogue indisponible, produit hors catalogue, ligne déjà manuelle, ou ligne existante sans échéance automatique (vérifiée sans résultat ou jamais vérifiée, état « Non vérifiée ») ; sinon la date calculée est seulement rappelée en lecture seule. La date saisie est persistée avec son origine (`eolSource = manual`) et **prime sur l'automatique** : ni le rafraîchissement paresseux ni le recalcul planifié ne la réécrivent, et un changement de produit ou de version ne la détruit pas. Effacer le champ rend la main au calcul, relancé aussitôt. La fiche et la vue transverse signalent l'origine (« saisie manuelle ») ; statuts et alertes s'appliquent à l'identique. Saisie et effacement sont journalisés dans l'onglet Modifications (« fin de vie », « origine de la fin de vie »).

**Où c'est dans le code.** Onglet `tab-technologies` → `frontend/src/components/technology/TechnologyTab.vue` et `TechnologyForm.vue` ; module back `backend/src/technology/` (schéma `technology.prisma`, énumération `TechnologyEolSource`).

**Permission.** Lecture : `TechnologyRead`. Écriture : `TechnologyWrite`.

## 3. Indice de Qualité (IQ)

**Ce que ça fait.** Score automatique de **0 à 100 %** mesurant la complétude/documentation d'une fiche. Il est affiché en temps réel (badge sur la fiche, colonne du catalogue, onglet **Qualité**) et recalculé automatiquement à chaque création/modification d'application.

**Comment c'est calculé.** Le calcul est centralisé dans `backend/src/common/utils/quality.utils.ts` (`calculateIQ`). Il évalue **11 règles** pondérées par trois niveaux d'importance, en comptant le nombre de critères **non satisfaits** par niveau :

- **Importance 1** (critères structurants) : description renseignée, au moins un hébergement déclaré, présence d'un acteur **MOA**.
- **Importance 2** : présence d'un acteur **MOE**, présence d'un acteur **TMA**.
- **Importance 3** : présence d'un acteur **hébergement** (`HEB`), d'un acteur **exploitation** (`REP`), conformité **PDMA** amorcée, conformité **DIMA** amorcée, **homologation** (date de fin) renseignée, lien de supervision **Snapvisu** présent.

Chaque niveau dispose d'un barème dégressif selon le nombre de manques (par exemple 50 / 5 / 3 / 0 / 0 pour l'importance 1), et le score final est la somme des trois sous-scores (plafonné à 100).

**Recalcul.**

- **Automatique** : `application.service.ts` appelle `updateApplicationQuality` lors de la création (≈ ligne 90) et de la mise à jour (≈ ligne 153) d'une application.
- **Global** : l'endpoint `GET /applications/data-quality/update` lance `updateAllApplicationsQualityInBackground` en tâche de fond (réponse `202 Accepted`).
- **Synthèse par fiche** : `GET /applications/:applicationId/quality-summary` alimente l'onglet `tab-quality` (`frontend/src/components/QualityTab.vue`).

**Où c'est dans le code (recalcul global, front).** Onglet d'administration « Indice de qualité » : `frontend/src/components/admin/AdminQualityTab.vue` (bouton « Calculer l'indice de qualité de toutes les applications »).

**Prochaines actions.** L'onglet Qualité affiche, sous le score, une barre de progression colorée (rouge / orange / vert selon le score) avec une phrase incitative (« Encore N actions pour progresser »), puis une checklist des critères IQ non satisfaits (issus de la même `quality-summary`), chacun avec un lien direct vers l'onglet à compléter (Informations générales, Acteurs, Conformités ou Liens). Comme le barème est dégressif par palier (et non additif — cf. ci-dessus), aucun delta de points n'est affiché par critère : seul un niveau d'impact qualitatif (fort / moyen / secondaire, dérivé du palier d'importance 1/2/3) est indiqué, pour rester honnête sur le fait que le gain réel dépend de ce qui est déjà renseigné.

- Front : `frontend/src/components/QualityScoreBar.vue` (barre + phrase) et `frontend/src/components/QualityNextActions.vue` (checklist), logique pure partagée dans `frontend/src/utils/quality-next-actions.ts`, les deux intégrés à `QualityTab.vue`.

**Permission.** Visible par tous (`AppRead`). Recalcul global : **administrateurs globaux** (`GlobalAdminManage`).

### 3.1 Campagnes de mise en qualité (#2282)

**Ce que ça fait.** Un administrateur cible un sous-ensemble d'applications via les **mêmes filtres que la recherche du catalogue**, puis crée une campagne (nom, message incitatif optionnel, **liste d'emails sponsors** optionnelle, date de début, date de fin indicative optionnelle). À la date de début — automatiquement via un cron quotidien, ou immédiatement via un déclenchement manuel — la campagne résout les applications correspondant au filtre, **fige leur IQ courant** (`iqAtStart`) par application ciblée, puis relance par email les acteurs **MOA/MOE** de chacune pour les inciter à compléter leur fiche. L'impact de la campagne (IQ moyen au départ vs IQ moyen actuel) est ensuite consultable en continu dans l'onglet admin, sans attendre la date de fin. Les sponsors de la campagne (un ou plusieurs) peuvent à tout moment recevoir un email récapitulatif de cet impact ; ceux disposant d'un compte reçoivent en complément une notification in-app.

**Où c'est dans le code.**

- Back : module `backend/src/quality-campaign/` (`quality-campaign.controller.ts`, `quality-campaign.service.ts` — résolution des cibles via `ApplicationService.search`, snapshot IQ, calcul d'impact), cron `cron/quality-campaign-cron.service.ts` (déclenchement quotidien à la date de début, gated par `EMAIL_CRON_ENABLED`). Schéma `quality-campaign.prisma` (`QualityCampaign.sponsorEmails: String[]`, `QualityCampaignTarget`). Emails : `EmailService.sendQualityCampaignReminderEmail` / `sendQualityCampaignSponsorReportEmail` (un seul email combiné, tous les sponsors en destinataires), templates `email/templates/quality-campaign-*.template.html`. Notifications in-app : `NotificationType.campaign_quality_reminder` (acteurs) et `NotificationType.campaign_quality_sponsor_report` (sponsors ayant un compte `User`).
- Front : point d'entrée `frontend/src/components/modal/CreateQualityCampaignModal.vue` (bouton « Créer une campagne qualité » dans `ApplicationSearchActions.vue`, pré-rempli avec le filtre courant de la recherche) ; gestion `frontend/src/components/admin/AdminQualityCampaignsTab.vue` + `QualityCampaignActions.vue` (onglet admin « Campagnes de mise en qualité ») ; saisie de la liste de sponsors via `frontend/src/components/form/SponsorEmailsInput.vue` (partagé entre création et édition) ; store `frontend/src/stores/qualityCampaignStore.ts`.

**Permission.** Création, gestion, déclenchement manuel : `QualityCampaignManage` — capacité du socle administrateur **global**, déléguable individuellement à un non-administrateur (#2282, #2446).

## 4. Signalements

**Ce que ça fait.** Permet de signaler une erreur ou une information manquante. Deux natures :

- **Signalement par application** : créé depuis la fiche, rattaché à l'application, visible dans son onglet « Signalements » ;
- **Signalement global** : non rattaché à une application, soumis à une permission dédiée.

Les contributeurs et administrateurs consultent l'ensemble des signalements, les commentent via des **notes** et font évoluer leur **statut** (en attente, en cours, traité). Une vue « Mes signalements » suit ceux que l'on a soumis. Des **notifications email** sont envoyées lors des changements d'état selon les préférences de l'utilisateur.

**Où c'est dans le code.**

- Front : `frontend/src/views/ReportsPage.vue` ; onglet de fiche `frontend/src/components/ApplicationReportsTab.vue` ; composants `frontend/src/components/Report/`.
- Back : `backend/src/report/report.controller.ts` (`GET`/`POST`/`PATCH`/`DELETE`), `report.service.ts`, et `user-notification.service.ts` (envoi d'email via `EmailService` à la transition de statut, conditionné par les préférences).

Depuis **Mes Signalements** ou **Tous les Signalements**, le lien de l’application ouvre son onglet **Signalements**. Si votre rôle donne le droit de gestion sur cette fiche, vous pouvez y modifier les notes et le statut. Les commandes dépendent des droits sur chaque application. Après la modification ou le retrait de votre affectation, la fiche actualise ses onglets et ses commandes.

**Permissions.**

- Lecture des signalements : `ReportRead` (socle Visiteur).
- Soumission sur une application : `ReportPost` (socle Visiteur).
- Signalement **global** : `CreateGlobalReport` (Contributeur+).
- Gestion (changement de statut, notes, suppression) : `ReportManage` (Contributeur+).

## 5. Abonnements et notifications

**Ce que ça fait.** Depuis une fiche, l'utilisateur **s'abonne** pour être notifié par email à chaque modification, et se désabonne à tout moment. La liste des applications suivies est consultable dans le profil (onglet « Mes abonnements »), et le catalogue peut être filtré sur les applications suivies.

**Administrateur à contacter dans le profil.** L'onglet « Mes informations » affiche, pour tout utilisateur sauf un administrateur global, la ligne « Administrateur » : lien `mailto:` vers l'admin scopé le plus proche de l'organisation de l'utilisateur (pour `A/B/C` : admin `A/B/C`, sinon `A/B`, sinon `A` ; un admin scopé ne se voit jamais lui-même), sinon l'admin global, sinon l'adresse support (même règle que le contact admin d'une fiche, cf. [Permissions & sécurité](./06-permissions-et-securite.md) §7.4).

**Où c'est dans le code.**

- Back : `POST /users/me/subscribe/:appId` et `DELETE /users/me/subscribe/:appId` (`backend/src/user/user.controller.ts`, `userService.subscribe` / `unsubscribe`).
- Front : profil `frontend/src/views/UserProfilePage.vue` (onglet `tab-content-followapp`, « Mes abonnements ») ; filtre catalogue `subscribersEmail`.

**Permission.** Tous les utilisateurs connectés (action sur son propre compte).

> **Note de terminologie.** Le commit `569430a8` parle de « favoris », mais l'implémentation effective repose sur le mécanisme d'**abonnement** (`subscribe`/`unsubscribe`) ci-dessus ; il n'existe pas d'entité « favori » distincte dans le code.

### 5.1 Centre de notifications in-app (#2280)

**Ce que ça fait.** En complément de l'email (canal principal), une cloche dans l'en-tête affiche un badge du nombre de notifications non lues. Un clic ouvre un panneau listant les événements récents pertinents pour l'utilisateur connecté (lu/non-lu distingués visuellement), avec une action « Tout marquer comme lu » et un lien vers l'historique complet (`/notifications`). Événements couverts : signalement créé (aux gestionnaires `ReportManage`) ou traité (à son auteur), acteur ajouté/modifié, application suivie modifiée, rappel de validation de fiche, organisation/permissions changées, compte bloqué/débloqué, campagne qualité (relance envoyée à l'acteur ciblé, rapport de résultats envoyé au sponsor — voir [3.1](#31-campagnes-de-mise-en-qualité)). Pas de rafraîchissement en tâche de fond : le compteur se met à jour à chaque navigation.

**Où c'est dans le code.**

- Back : module `backend/src/notification/` (`notification.controller.ts`, `notification.service.ts` — persistance, pagination, `findUsersWithReportManagePermission`) ; déclenché en complément de chaque email existant (`report/user-notification.service.ts`, `actor/actor.service.ts`, `user/user.service.ts`, `email/cron/email-cron.service.ts`, `email/cron/application-validation-cron.service.ts`). Schéma `notification.prisma` (`Notification`, `NotificationType`).
- Front : `frontend/src/stores/notificationStore.ts` ; cloche `frontend/src/components/notification/NotificationBell.vue` (slot `#after-quick-links` de `App.vue`) ; historique `frontend/src/views/NotificationsPage.vue`.

**Permission.** Tous les utilisateurs connectés (notifications scopées à l'utilisateur courant).

**Choix des destinataires.** Pour les fins de vie (`TechnologyWrite`) et les nouveaux signalements (`ReportManage`), le service vérifie les droits du rôle fonctionnel actuel de chaque acteur individuel de l’application. Les anciens droits du type d’acteur s’appliquent uniquement en l’absence de rôle. Un rôle sans matrice de permissions n’accorde aucun droit. Les signalements sont aussi adressés aux contributeurs, aux administrateurs et aux utilisateurs disposant de la permission individuelle `ReportManage`. Le service retire les doublons et exclut l’auteur du signalement de cette alerte.

**Fins de vie (#2236, #2519).** Le centre reçoit aussi les alertes `technology_end_of_life` : un cron propre (3 h 30, `TECHNOLOGY_EOL_NOTIFY_ENABLED`) prévient les acteurs porteurs de `TechnologyWrite` de chaque application dont une technologie franchit un palier (fin de vie, proche, hors support actif), une fois par technologie, statut et échéance (`NotificationLog`, cf. §2.9).

## 6. Historique global des modifications

**Ce que ça fait.** Journal d'audit transverse : chaque création, modification ou suppression d'information est tracée avec l'auteur, son organisation, la date et le type d'action. La page « Historique global » liste l'ensemble des événements, **filtrable par période** ; le détail d'une entrée est consultable.

**Où c'est dans le code.**

- Front : liste `frontend/src/views/MetadataPage.vue`, détail `frontend/src/views/MetadataDetailPage.vue` ; onglet de fiche `frontend/src/components/ApplicationMetadatasTab.vue`.
- Back : `backend/src/metadatas/metadatas.controller.ts` — `GET /metadatas` (filtrable), `GET /metadatas/:id`, et `GET /metadatas/.../first-last` (bornes de période). Schéma `metadata.prisma`.

**Permission.** Lecture : `MetadataRead` (socle Lecteur). Pas d'écriture manuelle : les métadonnées sont générées automatiquement.

## 7. Tableaux de bord

### 7.1 Qualité générale

Les cartes présentent les nombres d’applications, d’acteurs, de conformités et d’hébergements à la date affichée. Les utilisateurs habilités à consulter les technologies voient aussi le nombre d’applications concernées par une fin de vie dans leur périmètre. Une donnée indisponible est signalée sur sa carte.

Trois graphiques présentent la répartition des applications par indice de qualité, le nombre d’applications référencées par mois et l’évolution de l’IQ moyen. Chaque indicateur propose un sélecteur « Graphique / Tableau » pour consulter les mêmes valeurs dans les deux vues. La période et le regroupement choisis pour l’IQ moyen s’appliquent aux deux vues.

**Où c'est dans le code.**

- Front : `frontend/src/views/QualityPage.vue`, composée de `stats/GlobalStats.vue` (totaux), `stats/ApplicationsIqChart.vue` (répartition par IQ), `stats/ApplicationsChart.vue` (effectifs mensuels) et `stats/IqChart.vue` (tendance IQ).
- Back : `GET /applications/count-by-month`, `GET /applications/count-by-iq`, et `GET /stats/iq-avg/period` (`backend/src/stats/interfaces/stats.controller.ts`, paramètres `from`/`to`/`groupBy` : jour, semaine, mois, année).

**Permission.** Tous les utilisateurs connectés.

### 7.2 Dette technique (Time)

**Ce que ça fait.** Diagramme interactif positionnant les applications selon leur **maturité technique**, **maturité métier** et **maturité coût** (les informations de dette technique saisies). Les **mêmes filtres** que la recherche d'applications s'appliquent.

**Où c'est dans le code.**

- Front : `frontend/src/views/TimePage.vue`, graphe `frontend/src/components/technical-debt/TechnicalDebtChart.vue`, données via le composable `use-application-search` (`fetchTechnicalDebtPoints`).
- Back : `backend/src/technical-debt-info/` ; endpoint des points de dette `GET /technical-debts` (`technical-debt.controller.ts`).

**Permission.** `MDITList` (« Voir la liste des MDIT »), incluse dans le socle Lecteur et pouvant être configurée selon un périmètre organisationnel.

### 7.3 Suivi des fins de vie et inventaire des technologies

**Ce que ça fait.** Vue transverse répondant à « quelles technologies sont utilisées dans le parc, fins de vie ou non ? ». Par défaut, le filtre **Toutes les technologies (y compris à jour)** affiche les applications autorisées ayant déclaré au moins une technologie, avec leur stack complète. Les filtres de fin de vie permettent ensuite de cibler les technologies **en fin de vie**, celles qui le seront **dans moins de 6 mois**, ou celles qui sont **sorties du support actif**. La vue est servie par l'entrée de menu « Technologies » (#2413 ; le titre de page et l'onglet de la fiche suivent le même intitulé). Les filtres de statut, d'organisation (chemin ou sigle d'un acteur) et de recherche libre (libellé d'application ou produit) restreignent toujours la sélection au sein du périmètre autorisé.

Les trois statuts de fin de vie **partitionnent** la liste : une technologie déjà en fin de vie n'apparaît pas aussi sous « fin de support actif ». Le filtre « Toutes les technologies » est le seul cas **non partitionnant** : il n'ajoute rien à la partition, il la lève. Le classement est calculé côté serveur, pour que la vue transverse et la fiche s'accordent sur le statut d'une même technologie ; il vaut `null` pour une technologie sans fin de vie connue (uniquement atteignable via ce filtre), et la vue n'affiche alors aucune pastille de gravité.

**Fraîcheur des données.** La résolution endoflife.date est écrite sur `TechnologyStack` puis rafraîchie de deux façons :

- **paresseusement**, au GET d'une fiche, pour les technologies de cette fiche (TTL 7 jours) ;
- **globalement**, par le cron `EolRefreshService` (3 h du matin, `TECHNOLOGY_EOL_CRON_ENABLED`). Sans lui, une application que personne ne consulte ne serait jamais recalculée — précisément celle qu'une vue transverse doit signaler.

Le cron ne résout qu'**une fois par produit distinct** pour tout le run, et n'écrit rien lorsqu'endoflife.date ne répond pas : écraser une date valide par `null` et réarmer le TTL figerait la ligne une semaine sur une donnée non vérifiée.

Les lignes dont la fin de vie a été **saisie à la main** (`eolSource = manual`, #2454, cf. [2.9](#29-technologies)) sont exclues des deux rafraîchissements : la date d'un humain prime sur le calcul et n'est jamais réécrite ; seul l'effacement de la saisie rend la main à l'automatique. La vue les classe comme les autres et signale leur origine (« saisie manuelle »).

**Résolution du produit et de la version.** Le produit saisi librement est rapporté à un slug endoflife.date via le catalogue (noms, libellés, alias officiels), complété d'alias internes pour les saisies courantes que le catalogue ne couvre pas (« SQL Server », « .NET », « Postgres », « Java » → Oracle JDK, « OpenJDK » → Eclipse Temurin). La version est ensuite rapportée à un cycle de release, dans l'ordre : nom de cycle exact ou préfixe (« 20.11 » → 20), major seul si un unique cycle le porte (« 9 » → Tomcat 9.0), libellé commercial (« 2019 » → SQL Server 15.0), nom de code (« bookworm » → Debian 12). Un préfixe « v » est ignoré. Une version trop imprécise pour désigner un cycle (« Python 3 », « MySQL 8 » dont 8.0 et 8.4 n'ont pas la même échéance) ne reçoit **aucune date** : mieux vaut rien qu'une échéance empruntée à un autre cycle. Le cycle apparié est persisté (`eolCycle`, #2449) : produit suivi, version saisie mais aucun cycle apparié, la fiche affiche **« Version non reconnue »** et invite à préciser la saisie, là où un cycle connu sans échéance publiée (Apache 2.4) reste à « — » — des dates nulles seules ne distinguaient pas les deux.

**Indisponibilité d'endoflife.date.** Un échec réseau ou HTTP (délai dépassé, connexion absorbée par un proxy, 5xx, 404 sur l'URL du catalogue) ouvre un **disjoncteur** d'une minute (#2513) : pendant ce délai, aucune requête n'est tentée et toute résolution répond aussitôt « indisponible » — sans lui, chaque ouverture d'onglet ou enregistrement sans date manuelle attendait deux délais de cinq secondes. « Indisponible » n'écrit **rien** : la fin de vie existante n'est ni effacée ni son TTL réarmé, la ligne est retentée au prochain GET. Deux exceptions volontaires : quand le produit **ou** la version change pendant la panne, la ligne repasse « Non vérifiée » (#2516) — l'ancienne échéance ne vaut plus rien pour le nouveau produit et un `eolCheckedAt` frais l'aurait figée sept jours ; et sans catalogue (mode dégradé), un 404 sur un slug deviné vaut « indisponible » et non « Produit non suivi » (#2514) — la normalisation historique supprime les tirets que près de la moitié des slugs réels contiennent, et un proxy filtrant peut répondre 404 à tout. « Produit non suivi » n'est persisté qu'avec un catalogue en main.

**Applications supprimées.** La vue transverse et son total, les alertes in-app et le recalcul planifié ignorent les technologies d'une application au statut « supprimée » (#2515, `ACTIVE_APPLICATION_WHERE` dans `backend/src/technology/utils/eol-status.ts`). La recherche du catalogue, elle, n'applique aucune exclusion serveur : elle repose sur le filtre de statut par défaut du front (`DEFAULT_FILTERS.currentStatus__in`), et l'utilisateur peut afficher les fiches supprimées en cochant « Supprimée ». La fiche elle-même reste consultable.

**Où c'est dans le code.**

- Front : `frontend/src/views/EndOfLifePage.vue` (route `/technologies` ; `/fins-de-vie` redirige vers cette URL depuis #3020), store `frontend/src/stores/endOfLifeStore.ts`.
- Back : `GET /technologies/end-of-life` (`backend/src/technology/end-of-life.controller.ts`), service `end-of-life.service.ts`, règles de classement `utils/eol-status.ts`, recalcul planifié `eol-refresh.service.ts`.

**Tri.** Par libellé d'application. Trier par gravité supposerait d'ordonner sur un agrégat de la relation (la fin de vie la plus proche), ce que Prisma ne sait pas faire : un tri appliqué après pagination ne classerait que la page affichée et donnerait l'illusion d'un classement global. Pour cibler l'urgent, c'est le filtre de statut qui répond.

**Alertes aux gestionnaires.** `EolNotificationService` prévient, via le centre de notifications
in-app, les acteurs dont le type porte `TechnologyWrite` — ceux qui peuvent agir sur la stack. Une
entrée de `NotificationLog` par technologie **et par statut** garantit une alerte par palier franchi,
jamais une par exécution. La passe est séparée du rafraîchissement : un statut change aussi par
simple **écoulement du temps**, sans que la ligne soit réécrite, et c'est le cas le plus courant —
une échéance connue de longue date qui arrive à terme. Interrupteur dédié
`TECHNOLOGY_EOL_NOTIFY_ENABLED`, distinct de celui du recalcul — et depuis #2519 planifié à part (`EolNotificationService`, 3 h 30, indépendant de `TECHNOLOGY_EOL_CRON_ENABLED` et d'`ENDOFLIFE_ENABLED` : les saisies manuelles sont alertées même sans appel à endoflife.date). L'anti-répétition (`NotificationLog`) porte sur technologie + statut + **échéance** (#2518) : une montée de version ou une date ressaisie redonne droit à une alerte, et rien n'est journalisé tant que les notifications n'ont pas été créées. Recalculer est interne, prévenir des
utilisateurs est visible.

**Pourquoi les fins de vie n'entrent PAS dans l'IQ ni dans la maturité technique.** La question était
posée par #2236 ; la réponse est non, dans les deux cas.

- L'**IQ** mesure la complétude documentaire d'une fiche. Y injecter la fin de vie ferait baisser le
  score d'une fiche parfaitement remplie au motif qu'elle **déclare honnêtement** une technologie
  périmée : cela reviendrait à récompenser l'omission de sa stack technique. L'effet pervers est
  direct et contraire au but du référentiel.
- La **maturité technique** (`TechnicalDebtInfo`) est une **note humaine de 1 à 5**, saisie lors de
  la campagne annuelle « dette IT ». La dériver d'un calcul écraserait l'évaluation des métiers.

L'exposition aux fins de vie est donc restituée **à côté** des indicateurs, jamais dedans : par cette
vue, et par un compteur « Applications concernées par une fin de vie » dans les statistiques
globales. Un constat, pas une note.

**Permission.** La vue exige la capacité `TechnologyList` (#2801). Elle est accordée automatiquement aux administrateurs globaux et de périmètre ; les profils lecture et écriture doivent la recevoir explicitement. Avec un périmètre fonctionnel, seules les applications de l'organisation concernée et de ses descendants sont visibles, via leurs acteurs ou directions métier ; sans périmètre, la vue est globale. La page affiche **toutes les technologies, y compris à jour, par défaut**. Les filtres de statut, d'organisation et de recherche ne peuvent élargir les droits. Les utilisateurs standards et les droits d'acteur hors périmètre ne sont pas pris en charge dans cette vue. Les permissions `TechnologyRead` et `TechnologyWrite` des fiches restent indépendantes. Voir la [matrice d'accès](./06-permissions-et-securite.md#45-accès-à-la-vue-transverse-technologies-2801).

## 8. Export Excel

**Ce que ça fait.** Export au format Excel des résultats de recherche (avec les filtres en cours) ou de l'intégralité du référentiel.

Dans la feuille **Applications**, les colonnes **Tags**, **Finalités** et
**Populations cibles** portent le suffixe **[liste JSON v1]**. Chaque cellule
contient un tableau JSON de textes, par exemple
`["Piloter, contrôler","Autre finalité"]`. Ce format conserve les virgules
internes, guillemets, retours à la ligne et espaces de chaque élément lors d'un
export puis réimport sans modification. Conserver ces en-têtes pour réimporter
ce format. Pour modifier une liste, conserver les guillemets de chaque texte et
séparer les éléments par une virgule ; `[]` vide explicitement la liste, tandis
qu'une cellule laissée vide ne modifie pas sa valeur existante. Un tableau JSON
invalide ou contenant autre chose que des textes refuse la ligne et le rapport
en indique la raison, sans interrompre les suivantes.

Les fichiers historiques, sans ce suffixe, restent importables avec leur ancienne
convention : séparation par virgules, suppression des espaces autour des éléments
et omission des éléments vides. Leurs virgules internes ne peuvent pas être
distinguées des séparateurs ; refaire un export pour disposer du format réversible.
L'export HTML conserve sa présentation textuelle habituelle des listes.
Une feuille contenant à la fois l'ancien et le nouvel en-tête d'une même liste
est refusée avec un message dans le rapport : conserver un seul de ces en-têtes.

La feuille **Technologies** restitue une ligne par technologie accessible : application, produit,
version, fin de vie, fin de support actif, dernière version connue, source des dates et statut.
Le filtre **Fin de vie** de la recherche utilise le même classement que la fiche et la vue
Technologies ; il reste présent dans les recherches enregistrées et l'export filtré.

Depuis la vue **Technologies**, l'export Excel reprend la recherche, l'organisation, le statut et
le tri courants sur toutes les pages. Il nécessite `TechnologyList` et `DataExport` et reste
limité au périmètre autorisé. Les dates proviennent des données déjà enregistrées, sans nouvel
appel à endoflife.date.

**Où c'est dans le code.** `GET /applications/export/excel` (`backend/src/applications/application.controller.ts`) ; services `ApplicationExportService` (export filtré, `exportSearchResultsToExcel`) et `ExportApplicationsUseCase` (export total). Le fichier est renvoyé en pièce jointe `applications_export.xlsx`. Déclenchement depuis `ApplicationSearchActions.vue`.

**Permission.** `DataExport` (administrateurs, ou attribution explicite). La feuille Technologies
respecte en plus le droit `TechnologyRead` du demandeur sur chaque application.

### Fiche produit PowerPoint

Depuis une fiche application, **Exporter la fiche produit en PowerPoint** télécharge un
fichier `.pptx` modifiable. La synthèse reprend le nom et le cycle de vie, le nom court,
l'identifiant, les directions métier, le type, la description, les objectifs, les populations,
les noms alternatifs, les tags et l'IQ. La mise en page suit la fiche produit du ticket #434.
Les informations de relation client, d'usage et de budget absentes du modèle RefApp sont
indiquées comme non renseignées. Les textes trop longs pour la synthèse sont conservés
intégralement dans des diapositives de détail.

**Permission.** `AppRead` : les profils sans droits administrateur peuvent exporter les
informations générales qu'ils consultent. L'export ne contient ni dette technique, ni contacts,
ni détails d'exploitation. `ApplicationProductExportService` sélectionne explicitement ces
champs. Le client généré appelle `POST /applications/:applicationId/export/powerpoint`.

Le correctif pnpm de PptxGenJS 4.0.1 supprime les références à des masques inexistants
dans les fichiers de plusieurs diapositives ([défaut amont #1444](https://github.com/gitbrent/PptxGenJS/issues/1444)).
Un test vérifie que chaque partie déclarée dans le fichier OpenXML existe dans l'archive.

**Traçabilité.** Le journal central `ActionLog` conserve l'utilisateur, l'application dans le
chemin, la date et le statut de la requête, avec l'administrateur réel en cas d'impersonation.
Une métadonnée `export` est aussi rattachée à la fiche après génération du fichier ; elle ne
modifie pas la date de dernière mise à jour affichée sur la fiche et ne déclenche pas de
notification de changement aux abonnés. La trace est également exclue du digest quotidien
et du calcul des relances de validation.

## 9. Administration

Dans **Administration**, choisissez **Utilisateurs** pour gérer les comptes et les affectations ou **Droits** pour configurer et vérifier les habilitations (#3646). Pour un administrateur global, les onglets apparaissent dans cet ordre.

| Groupe       | Onglets                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------- |
| Utilisateurs | Gestion des utilisateurs, Gestion des organisations, Gestion des acteurs, Directions métier |
| Droits       | Types de rôles, Types d’acteurs, Matrice des permissions, Diagnostic des droits             |

Le panneau (`frontend/src/views/AdminPage.vue`) masque les groupes sans onglet autorisé. Un lien direct, le rechargement de la page ou le retour du navigateur rétablit le groupe et l’onglet accessibles. Les groupes **Campagnes** et **Gestion** conservent leurs règles d’accès.

- **Gestion des utilisateurs** (`admin/AdminUsersTab.vue`) : liste des utilisateurs (humains et comptes techniques), modification du rôle (Visiteur, Lecteur, Contributeur, Administrateur), rattachement à une organisation, et attribution de **permissions individuelles** complémentaires (couche 2). Un utilisateur peut aussi être **bloqué** (ex : a quitté le ministère) via `POST /users/:id/block` / `POST /users/:id/unblock` : un utilisateur bloqué est rejeté par `AuthMiddleware` à l'authentification (JWT SSO ou token API), quel que soit son moyen d'accès ; un administrateur ne peut pas bloquer son propre compte, ni impersonner un utilisateur bloqué. Notification par email à chaque changement d'état. La colonne **Consultation** propose deux accès distincts : **Permissions** pour les droits et l'historique de leurs modifications ; **Connexions** pour l'**historique des connexions** de l'utilisateur (`GET /users/:id/connexion-logs`, une ligne par jour et par contexte d'authentification, avec le mode et le fournisseur d'identité transmis) : c'est l'outil du support pour vérifier ce que le SSO transmet réellement, pendant la phase d'observation comme après activation. Module back `backend/src/user/`.
- **Gestion des organisations** (`admin/AdminOrganizationsTab.vue`) : création/modification/suppression, rattachement d'une **direction métier** à l'organisation. Permission `GlobalAdminManage`. Modules `backend/src/organizations/`, `backend/src/organization-maia-references/`.
- **Directions métier** (`admin/AdminBusinessDivisionsTab.vue`) : création/modification/suppression des directions métier (nom unique) rattachables aux organisations et aux applications. Écritures sous `GlobalAdminManage`. Module `backend/src/business-division/`.
- **Gestion des tags** (`admin/AdminTagsTab.vue`) : tags libres attachables aux applications. Module `backend/src/tag/`.
- **Gestion des sources** (`admin/AdminLabelSourcesTab.vue`) : sources contextualisant les noms alternatifs (labels). Modules `backend/src/labels/`, `backend/src/label-source/`.
- **Indice de qualité** (`admin/AdminQualityTab.vue`) : recalcul global de l'IQ (voir [section 3](#3-indice-de-qualité-iq)).
- **Revue datasteward** (`admin/AdminCorrelationsTab.vue`) : suggestions de rapprochement entre applications proches (doublons potentiels), détectées automatiquement à partir de la similarité des noms, des données partagées et des acteurs communs. Chaque suggestion affiche la paire, le score et le détail des signaux ; l'administrateur accepte (la relation `is_correlated_with` apparaît alors sur les deux fiches) ou rejette (la paire n'est plus proposée). La détection peut aussi être lancée à la demande. Permission `GlobalAdminManage`. Module `backend/src/relationship/correlation/`.
- **Types de rôles** (`admin/AdminRoleTypesTab.vue`) regroupe les rôles fonctionnels, leurs droits et leurs rattachements. Un nouveau rôle démarre sans droit. Modifier son libellé et sa description conserve son code, ses droits et ses rattachements. Voir [comment modifier les droits partagés](#modifier-les-droits-partagés-ou-supprimer-un-rôle).
- **Types d’acteurs** (`admin/AdminActorTypesTab.vue`) permet de créer, modifier et supprimer un type, de consulter ses droits hérités et de changer son rôle. **Gestion des acteurs** reste dédié aux affectations des acteurs sur les applications.
- **Matrice des permissions** (`admin/AdminPermsMatrixTab.vue`) permet de [modifier ensemble les droits de plusieurs rôles](#préparer-des-modifications-sur-plusieurs-rôles-3638). Chaque ligne regroupe un rôle et les types d’acteurs qui héritent de ses droits. Voir les [règles d’héritage](./06-permissions-et-securite.md#5-permissions-par-type-dacteur).
- **Journal des actions** (`admin/AdminActionLogsTab.vue`) : consultation paginée du journal centralisé des requêtes HTTP mutantes (`GET /action-logs`, réservé `GlobalAdminManage`), combinant période, méthode HTTP, identité effective, administrateur réel, filtre « sous impersonation uniquement » et recherche libre, avec fenêtre modale de détail en lecture seule (identifiant, horodatage complet, méthode, chemin, statut HTTP et identités distinctes). Module `backend/src/action-log/`.

**Permissions.** Parmi ces huit onglets, seuls **Gestion des utilisateurs** et **Gestion des acteurs** sont accessibles avec `AdminPanelManage`. Les listes et les modifications respectent le périmètre de l’administrateur. Les six autres onglets exigent `GlobalAdminManage`. Voir les [règles d’accès au panneau et les délégations de campagne](./06-permissions-et-securite.md#64-effet-sur-les-onglets-dadministration). La suppression d'application (`DELETE /applications/:applicationId`) et certaines actions (création de type d'acteur) relèvent également de droits administrateurs.

**Suppression d'une application.** C'est un effacement définitif porté par les cascades du schéma Prisma (`onDelete: Cascade` sur toutes les relations vers `Application`, y compris `Report → ReportHistory` depuis #2542) : la fiche, ses métadonnées d'historique, ses signalements et leurs historiques disparaissent ensemble. Si une contrainte bloque malgré tout la cascade (relation sans règle `onDelete`), l'API répond `409 Conflict` en nommant la dépendance (`ApplicationService.mapDeleteError`) et le front relaie ce message, au lieu d'une erreur 500 opaque. Une suppression logique (conservation de l'historique, restauration) reste une évolution ouverte dans #2542.

### Diagnostic des droits effectifs (#3486)

Dans **Administration → Droits → Diagnostic des droits**, un administrateur global recherche un utilisateur et une application, puis consulte leurs droits sans les modifier. Le résultat présente les affectations individuelles et de groupe, les rôles fonctionnels hérités et les décisions de lecture/écriture. Chaque droit est accompagné de toutes ses sources ; les droits applicatifs et les autres droits globaux sont présentés séparément.

Choisir une autre application retire les sources propres à la précédente. Le résultat est effacé dès qu'un champ de sélection est retapé et à chaque changement d'onglet. Une erreur laisse les sélections disponibles pour réessayer. Les comptes bloqués sont signalés et tous leurs accès sont indiqués refusés.

Ce diagnostic daté décrit les habilitations du compte enregistré. Les restrictions d'une session particulière, d'un jeton ou d'une impersonation ne sont pas simulées. Relancer la consultation après une modification des droits. L'onglet et son API exigent `GlobalAdminManage` ; les administrateurs de périmètre n'y ont pas accès. Voir [Permissions et sécurité](./06-permissions-et-securite.md#76-diagnostic-des-droits-dun-compte-3486).

## 10. Niveau d'authentification : carte agent ou double authentification

Le SSO admet plusieurs modes de connexion. Lorsque le contrôle est activé (`AUTH_LEVEL_MODE=enforce`, #1985), une session sans authentification forte reconnue **ne peut consulter aucune donnée du référentiel**. Cela inclut les recherches, fiches, signalements, statistiques, profil, notifications et jetons. Les droits du compte restent enregistrés et redeviennent disponibles après une authentification forte. Voir [Permissions et sécurité](./06-permissions-et-securite.md) et [Qualification IAP](./13-integration-iap.md).

Le contenu principal affiche un écran **« Authentification forte requise »** (`WeakAuthBanner.vue`), avec une explication adaptée si le fournisseur n'a pas transmis le mode. La recherche, la navigation applicative, le profil et les notifications ne sont pas affichés. Un lien d'aide est proposé s'il est configuré.

Le bouton **« Se reconnecter »** force une nouvelle authentification et conserve la destination demandée. Si le fournisseur renvoie encore une session faible, le bouton propose **« Se déconnecter puis se reconnecter »**. Si ce second parcours échoue également, l'écran oriente vers le support. La bascule est conservée après rechargement. Le frontend attend la confirmation du backend avant de réafficher les données.

En `observe`, le niveau est visible dans le profil sans effet sur l'accès. L'activation de `enforce` reste un acte d'exploitation après qualification des parcours réels ; les fixtures locales ne prouvent pas le comportement de Passage2.

## 11. Récapitulatif des fonctionnalités et permissions

| Fonctionnalité                      | Emplacement principal (code)                                                    | Permission requise                                                                                |
| :---------------------------------- | :------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------ |
| Catalogue et recherche              | `ApplicationSearchPage.vue` · `GET /applications`                               | `AppList` + `AppRead`                                                                             |
| Filtres sauvegardés                 | `SavedFiltersPanel.vue` · `backend/src/saved-filter`                            | utilisateur connecté                                                                              |
| Fiche – Informations générales      | `InformationsGenerales.vue`                                                     | Lecture `AppRead` · Écriture `AppWrite` / `AppWritePriority`                                      |
| Fiche – Acteurs                     | `actor/ActorTab.vue` · `backend/src/actor`                                      | `ActorRead` / `ActorWrite`                                                                        |
| Fiche – Statuts                     | `StatusTab.vue` · `backend/src/statuses`                                        | `AppRead` / `AppWrite`                                                                            |
| Fiche – Hébergement                 | `hosting/` · `backend/src/hostings`                                             | `HostingRead` / `HostingWrite`                                                                    |
| Fiche – Conformités (6 axes)        | `compliances/` · `backend/src/compliances`                                      | `ComplianceRead` / `ComplianceWrite`                                                              |
| Fiche – RGAA                        | `compliances/RgaaComplianceSection.vue` · `backend/src/rgaa`                    | voir [./10](./10-accessibilite-rgaa.md)                                                           |
| Fiche – Relations (graphe D3)       | `RelationshipsTab.vue` · `RelationShipGraph.vue`                                | `RelationRead` / `RelationWrite`                                                                  |
| Fiche – Liens externes              | `LinksTab.vue` · `backend/src/links`                                            | `LinkRead` / `LinkWrite`                                                                          |
| Fiche – Sources de données          | `data-application/DataApplicationTab.vue`                                       | `AppWrite` (Contributeur+)                                                                        |
| Fiche – Technologies et fins de vie | `technology/TechnologyTab.vue` · `EndOfLifePage.vue` · `backend/src/technology` | `TechnologyRead` / `TechnologyWrite` · vue transverse : `TechnologyList` et périmètre fonctionnel |
| Indice de Qualité                   | `quality.utils.ts` · `QualityTab.vue`                                           | Lecture `AppRead` · Recalcul global `GlobalAdminManage`                                           |
| Campagnes de mise en qualité        | `backend/src/quality-campaign` · `AdminQualityCampaignsTab.vue`                 | `QualityCampaignManage`                                                                           |
| Signalements                        | `ReportsPage.vue` · `backend/src/report`                                        | `ReportRead` / `ReportPost` · gestion `ReportManage` · global `CreateGlobalReport`                |
| Abonnements / notifications         | `UserProfilePage.vue` · `POST /users/me/subscribe/:appId`                       | utilisateur connecté                                                                              |
| Profil – administrateur à contacter | `UserInfoTab.vue` · `GET /users/me/contact-admin`                               | utilisateur connecté (ligne masquée pour un admin global)                                         |
| Historique global                   | `MetadataPage.vue` · `backend/src/metadatas`                                    | `MetadataRead`                                                                                    |
| Tableau de bord Qualité             | `QualityPage.vue` · `GET /stats/iq-avg/period`                                  | utilisateur connecté                                                                              |
| Diagramme Time (dette technique)    | `TimePage.vue` · `backend/src/technical-debt-info`                              | `MDITList`                                                                                        |
| Export Excel                        | `GET /applications/export/excel`                                                | `DataExport` (admin)                                                                              |
| Administration                      | `AdminPage.vue` · `backend/src/user`, `organizations`, `tag`, `permissions`     | `AdminPanelManage` · `GlobalAdminManage` (+ `OrganizationManage`, etc.)                           |
| Niveau d'authentification (#1985)   | `WeakAuthBanner.vue` · `backend/src/auth-level`                                 | en mode `enforce`, tout accès au référentiel exige une session forte                              |

---

**Voir aussi :** [Modèle de données](./04-modele-de-donnees.md) · [Permissions et sécurité](./06-permissions-et-securite.md) · [Architecture frontend](./09-architecture-frontend.md) · [Accessibilité RGAA](./10-accessibilite-rgaa.md).

## Rappel d’expiration des jetons API

Un traitement horaire envoie une notification in-app au créateur humain d’un jeton actif, personnel ou de service, lorsqu’il expire dans les 168 prochaines heures. Le message contient son nom, son échéance (heure de Paris) et un lien vers **Profil → Mes tokens**. Aucun secret ni hash n’est inclus, et les permissions de régénération restent inchangées.

Chaque échéance est notifiée au plus une fois, même après suppression de la notification ou redémarrage. Une régénération avec une autre échéance permet un nouveau rappel. Un jeton révoqué ou déjà expiré est ignoré. Un créateur bloqué ou non humain ne reçoit rien ; un compte débloqué avant expiration redevient éligible. Aucun destinataire de remplacement, email ou renouvellement automatique n’est prévu.

Les rappels et leur journal sont enregistrés dans une même transaction. Un échec est journalisé puis retenté au passage suivant. Le backend doit fonctionner avant l’expiration ; le premier passage après déploiement traite aussi les jetons déjà dans la fenêtre de sept jours.

## Rôle associé à un type d’acteur

### Préparer des modifications sur plusieurs rôles (#3638)

Dans **Administration → Droits → Matrice des permissions**, chaque ligne présente un rôle et ses types d’acteurs, même si aucun type n’est encore associé. Le tableau affiche uniquement les droits accordés par le rôle. Le choix **Rien** indique que le rôle n’accorde aucun droit dans ce domaine. Les droits globaux restent applicables.

1. Dans la liste déroulante de chaque cellule, choisissez **Rien**, **Lecture** ou **Écriture**. L’écriture inclut la lecture. Lorsque la lecture est obligatoire, la liste propose uniquement **Lecture** et **Écriture**. Au clavier, utilisez **Tabulation** pour passer d’une liste à l’autre.
2. Repérez les cellules marquées **Modifié**. Pour l’historique, seuls **Rien** et **Lecture** sont proposés. Pour les signalements, choisissez **Rien**, **Lecture**, **Publication**, **Lecture et publication** ou **Gestion**. La gestion inclut la lecture et la publication. La mention **W** (écriture seule) signale un ancien droit, conservé tant que vous ne choisissez aucun niveau dans cette cellule.
3. Choisissez **Enregistrer** pour comparer les anciennes et nouvelles valeurs et vérifier les types concernés. **Revenir à la saisie** conserve le brouillon. **Annuler** rétablit toutes les valeurs chargées.
4. Vérifiez le **profil par défaut** s’il apparaît dans l’aperçu. Ces droits concernent les utilisateurs sans affectation sur l’application.
5. Choisissez **Confirmer les modifications** pour appliquer le lot. Les types d’acteurs héritent immédiatement des nouveaux droits. **Voir l’historique** affiche une entrée par rôle modifié avec l’auteur, la date et les valeurs avant et après.

Si un autre administrateur modifie les droits ou les rattachements d’un rôle concerné, l’enregistrement de tout le lot est suspendu. Relisez l’aperçu actualisé et confirmez à nouveau, même pour un seul rôle. Les changements déjà appliqués disparaissent de l’aperçu. En cas d’échec sur un rôle, aucun changement du lot n’est appliqué.

### Modifier les droits partagés ou supprimer un rôle

Dans **Administration → Droits → Types de rôles**, choisissez **Créer un type de rôle** pour ajouter un rôle sans droits. Le code unique et le libellé sont obligatoires. La description est facultative.

Chaque ligne indique le nombre de types d’acteurs rattachés. **Consulter** affiche leur liste et les permissions du rôle. **Modifier** permet de changer le libellé et la description en conservant le code, les permissions et les rattachements.

Choisissez **Permissions** sur la ligne du rôle ou **Modifier les permissions** dans sa fiche. La matrice s’ouvre sur la ligne de ce rôle. Après la saisie, cliquez sur **Enregistrer** et vérifiez les changements et la liste des types d’acteurs concernés. **Confirmer les modifications** applique les droits à tous ces types, y compris pour leurs affectations existantes. Pour modifier un seul type, changez son rattachement.

**Supprimer** indique les types d’acteurs à réaffecter. Un rôle système reste protégé, même sans rattachement. Pour un rôle ordinaire libre, **Annuler** conserve le rôle et **Confirmer** supprime le rôle et sa matrice. Si un type d’acteur a été rattaché entre-temps, la suppression est refusée et la fenêtre indique le type concerné. Le journal des permissions retrace les suppressions réussies.

### Associer un rôle ou en changer

Dans **Administration → Droits → Types d’acteurs**, choisissez **Ajouter un type d’acteur**. La création d’un type d’acteur demande un type de rôle existant (#3479). Lorsque deux rôles portent le même nom, leur code permet de les distinguer, y compris pour les rôles issus de la migration. Le formulaire présente sa matrice en lecture seule avant validation, puis conserve le rattachement sans dupliquer les permissions.

Pour changer le rôle d’un type existant (#3480), cliquez sur **Modifier le rôle** sur la ligne du type concerné. Choisissez le nouveau rôle, puis **Prévisualiser**. L’aperçu indique les droits gagnés, les droits perdus et le nombre d’affectations par application. **Annuler** conserve le rôle actuel. **Confirmer le changement de rôle** applique les droits aux affectations existantes et inscrit le changement dans l’historique de la matrice.

### Modifier ou supprimer un type d’acteur (#3644)

Dans **Types d’acteurs**, choisissez **Modifier** pour changer le libellé ou la description. Le code, les affectations aux applications et les droits hérités restent inchangés.

Pour retirer un type inutilisé, choisissez **Supprimer** puis **Confirmer la suppression**. Le rôle associé et ses permissions sont conservés. Si une personne ou un groupe utilise encore ce type, la suppression est bloquée. Vous pouvez modifier les affectations individuellement dans **Gestion des acteurs** ou les réaffecter toutes à un autre type. Le type par défaut reste nécessaire aux utilisateurs sans affectation.

### Réaffecter tous les acteurs à un autre type

Dans **Types d’acteurs**, l’administrateur global choisit **Réaffecter** sur la ligne du type utilisé ou **Réaffecter les acteurs** après une suppression bloquée. Le type par défaut est exclu du transfert.

1. Choisissez le type de destination. Par défaut, le type d’origine reste disponible après le transfert. Cochez **Supprimer le type d’origine après la réaffectation** pour le retirer en même temps. Le rôle associé est conservé.
2. Choisissez **Prévisualiser**. Vérifiez le nombre d’affectations individuelles et de groupes, les applications et les éventuelles fiches sans application. Les gains et pertes portent sur les droits hérités du type. Les autres sources de droits d’un utilisateur restent inchangées.
3. Vérifiez les éventuels doublons. Sur une même application, deux fiches individuelles de même adresse électronique ou deux groupes de même organisation ne peuvent pas aboutir au même type lors du transfert. Corrigez les doublons signalés dans **Gestion des acteurs**, puis relancez l’aperçu.
4. Confirmez le transfert. Si les affectations ou les droits ont changé depuis l’aperçu, vérifiez un nouvel aperçu. Le transfert, sa trace dans l’historique et la suppression éventuelle du type sont enregistrés ensemble. Les fiches des acteurs conservent leurs identifiants et leurs liens aux applications.

### Consulter les droits d’un type d’acteur (#3481)

Dans **Types d’acteurs**, choisissez **Droits hérités**. La fiche indique le rôle source et ses droits en lecture seule. Le lien sous le tableau place le focus sur la ligne de ce rôle dans la matrice. Pour un type historique sans rôle, la fiche précise la source des droits et ne propose aucun lien vers un rôle.

Après un changement de rôle, si la liste ne peut pas être actualisée, les anciens rattachements restent masqués. **Réessayer** relance uniquement la consultation.

Dans **Matrice des permissions**, cliquez sur le nom d’un type d’acteur sous son rôle pour ouvrir sa
fiche de droits. Elle indique le rôle source (code et libellé), affiche sa
matrice en lecture seule et propose un lien ouvrant ce rôle dans l’onglet
**Types de rôles**. Ce parcours et l’API de consultation sont réservés aux
administrateurs globaux. Les types sans rôle ne figurent pas dans cette matrice.

### Vérifier une modification dans le journal des habilitations (#3485)

En haut de **Matrice des permissions**, choisissez **Voir l’historique**. Repérez la modification du rôle ou du rattachement par sa date, son auteur et l’objet concerné. Le détail permet de comparer les anciennes et les nouvelles valeurs. Pour vérifier ce que l’utilisateur peut faire sur une application après le changement, relancez le [diagnostic des droits](#diagnostic-des-droits-effectifs-3486).

Lors de la suppression d’un type d’acteur rattaché à un rôle, l’historique conserve une entrée **Fin du rattachement du type d’acteur**. Elle indique le type supprimé, son ancien rôle et l’auteur de la suppression.

Pour vérifier les parcours de bout en bout, suivre la [recette des habilitations par rôle](./recette-habilitations.md).
