# Protocole de non-régression — Administration des référentiels (`ADM-`)

> Complète `permissions.md`, qui couvre l'accès au panneau admin, les utilisateurs et la matrice de
> permissions, mais pas la gestion des référentiels (organisations, tags, sources de noms
> alternatifs) ni les traitements de batch. Page admin : `/administration`. Utilisateur par défaut :
> `admin` / `pass`.

| Légende           |                                                                              |
| :---------------- | :--------------------------------------------------------------------------- |
| **Automatisé** ✅ | tests Playwright dédiés dans `e2e/tests/administration-referentiels.spec.ts` |
| **Statut**        | 🟢 automatisé — 21 cas couverts par la CI                                    |

---

### ADM-01 — Créer une organisation et la retrouver dans le catalogue ✅

- **Action** : Administration → Utilisateurs → Gestion des organisations → créer une organisation (chemin, sigle, URL).
- **Résultat attendu** : elle apparaît dans `admin-organizations-table` ; elle est sélectionnable dans
  le filtre Organisation du catalogue (`organization-filter-input`, voir CAT-05).

### ADM-02 — Modifier une organisation ✅

- **Datafeature** : organisation de test créée via l'API (nettoyée en fin de test).
- **Action** : `admin-organization-edit-btn` → changer le sigle ou l'URL → enregistrer.
- **Résultat attendu** : toast de succès ; la ligne dans `admin-organizations-table` reflète les
  nouvelles valeurs sans recharger la page.

### ADM-03 — Gérer les références MAIA d'une organisation ✅

- **Datafeature** : organisation de test créée via l'API (nettoyée en fin de test).
- **Action** : sur une organisation, `organization-maia-reference-add-btn` pour ajouter une référence,
  `organization-maia-reference-delete-btn` pour la retirer.
- **Résultat attendu** : la colonne « Refs MAIA » de `admin-organizations-table` reflète l'ajout et le
  retrait.

### ADM-04 — Supprimer une organisation ✅

- **Datafeature** : une organisation de test sans application ni acteur rattaché.
- **Action** : `admin-organization-delete-btn` → confirmer.
- **Résultat attendu** : l'organisation disparaît de `admin-organizations-table` et du filtre
  Organisation du catalogue.

### ADM-05 — Cycle de vie d'un tag ✅

- **Action** : administration → onglet Tags → créer un tag → `admin-tag-edit-btn` pour le renommer →
  `admin-tag-delete-btn` pour le supprimer.
- **Résultat attendu** : le tag créé est disponible dans le sélecteur de tags d'une fiche application
  pendant son existence ; `admin-tags-table` reflète chaque étape ; le compteur d'applications liées
  est cohérent.

### ADM-06 — Cycle de vie d'une source de noms alternatifs ✅

- **Action** : administration → onglet Sources de noms alternatifs → rechercher le nom de la
  future source (zéro résultat) → créer cette source sans changer la recherche →
  `admin-label-source-edit-btn` pour la modifier → `admin-label-source-delete-btn` pour la supprimer.
- **Résultat attendu** : la création rafraîchit immédiatement la liste filtrée, sans rechargement
  ni nouvelle recherche ; `admin-label-sources-table` reflète chaque étape ; le compteur de noms
  alternatifs liés est cohérent.

### ADM-07 — Créer une campagne dette IT et la retrouver ✅

- **Datafeature** : nettoyage idempotent du millésime de test via l'API admin (suppression si présent).
- **Action** : administration → onglet Campagnes dette IT → `admin-create-campaign-btn` pour créer une
  campagne (millésime + libellé) → vérifier sa présence dans `admin-campaigns-table` →
  `admin-campaign-delete-btn` pour la supprimer.
- **Résultat attendu** : la campagne créée apparaît dans le tableau ; sa suppression la retire ; les
  actions admin sont réservées au privilège `AdminPanelManage`.

### ADM-08 — Importer un acteur via un fichier Excel (création) ✅

- **Datafeature** : une application existante (lecture API) et un type d'acteur (résolu en base) ;
  le classeur Excel est généré à la volée au format de l'export (onglet « Acteurs »).
- **Action** : administration → onglet Batch de données → section « Import Excel des acteurs » →
  sélectionner le fichier (`admin-import-actors-file`) → `admin-import-actors-submit`.
- **Résultat attendu** : le rapport d'exécution (`admin-import-report`) indique « 1 créé(s) » et
  « 0 en erreur », est téléchargeable (`admin-import-report-download`), et l'acteur est bien créé.

### ADM-09 — Importer un acteur via un fichier Excel (mise à jour) ✅

- **Datafeature** : un acteur de test créé via l'API (nettoyé en fin de test) ; le classeur Excel
  reprend son « ID Acteur » avec un nom modifié.
- **Action** : administration → onglet Batch de données → section « Import Excel des acteurs » →
  importer le fichier contenant l'identifiant de l'acteur.
- **Résultat attendu** : le rapport indique « 1 mis à jour » et « 0 en erreur » ; la modification du
  nom est appliquée à l'acteur existant (même identifiant).

### ADM-10 — Import Excel : ligne fautive consignée, traitement poursuivi ✅

- **Datafeature** : une application existante et un type d'acteur (résolu en base) ; le classeur
  contient deux lignes — une valide (création) et une fautive (rôle inexistant, non résolu).
- **Action** : administration → onglet Batch de données → section « Import Excel des acteurs » →
  importer le fichier multi-lignes.
- **Résultat attendu** : le traitement continue malgré l'erreur ; le rapport indique « 1 créé(s) » et
  « 1 en erreur » avec le motif (« introuvable »). La ligne valide est créée, la fautive ne l'est pas.

### ADM-11 — Importer une conformité via un fichier Excel (création) ✅

- **Datafeature** : une application jetable créée en base (la conformité est 1:1) ; le classeur
  contient un onglet « Conformités » avec quelques champs (impact métier, durée DIMA, DSFR).
- **Action** : administration → onglet Batch de données → section « Import Excel » → importer le
  fichier contenant l'onglet « Conformités ».
- **Résultat attendu** : le rapport indique « 1 créé(s) » et « 0 en erreur » ; la conformité est
  créée avec les valeurs coercées (booléen « Oui » → vrai, durée entière).

### ADM-12 — Importer une conformité via un fichier Excel (mise à jour) ✅

- **Datafeature** : une application jetable avec une conformité initiale posée en base.
- **Action** : administration → onglet Batch de données → section « Import Excel » → importer un
  fichier « Conformités » modifiant l'impact métier.
- **Résultat attendu** : le rapport indique « 1 mis à jour » et « 0 en erreur » ; la conformité
  existante (même application) reflète la nouvelle valeur.

### ADM-13 — Importer une application via un fichier Excel (mise à jour) ✅

- **Datafeature** : une application jetable créée en base ; le classeur reprend son « Identifiant »
  (onglet « Applications ») avec un libellé modifié.
- **Action** : administration → onglet Batch de données → section « Import Excel » → importer le
  fichier contenant l'identifiant de l'application.
- **Résultat attendu** : le rapport indique « 1 mis à jour » et « 0 en erreur » ; le nouveau libellé
  est appliqué à l'application existante en base.

### ADM-14 — Importer une application via un fichier Excel (création) ✅

- **Datafeature** : aucune (l'application est créée par l'import) ; le classeur contient une ligne
  « Applications » sans identifiant (libellé + description).
- **Action** : administration → onglet Batch de données → section « Import Excel » → importer le
  fichier.
- **Résultat attendu** : le rapport indique « 1 créé(s) » et « 0 en erreur » ; une application au
  libellé fourni existe désormais en base (nettoyée en fin de test).

### ADM-15 — Importer un hébergement via un fichier Excel (création) ✅

- **Datafeature** : une application jetable créée en base ; le classeur contient une ligne
  « Hébergements » rattachée à son « ID Application » (fournisseur/site/plateforme).
- **Action** : administration → onglet Batch de données → section « Import Excel » → importer le
  fichier.
- **Résultat attendu** : le rapport indique « 1 créé(s) » et « 0 en erreur » ; l'application possède
  désormais un hébergement (l'option d'hébergement est résolue ou créée comme via l'API).

### ADM-16 — Panneau d'administration limité au périmètre d'un administrateur scopé (#2446) ✅

- **Datafeature** : le seed QA (`pnpm db:seed:qa`) doit fournir le compte `scope-admin` avec
  le périmètre TOTO/ et sans délégation de campagne.
- **Action** : se connecter en `scope-admin` → administration, puis ouvrir le lien
  `/administration?tab=tab-permission-diagnostic`.
- **Résultat attendu** : seule la tuile « Utilisateurs » est proposée, avec les onglets
  « Gestion des utilisateurs » et « Gestion des acteurs ». Les onglets « Gestion des organisations »
  et « Directions métier » sont absents, tout comme les tuiles « Droits », « Campagnes » et « Gestion ».
  Le lien direct ne donne pas accès au diagnostic.
- **Remplace** l'ancien cas « Import refusé hors périmètre » (#1890) : depuis #2446, l'import Excel
  relève de l'administration globale et n'est plus atteignable par un administrateur scopé — le
  refus côté API est couvert par `backend/tests/scoped-admin-perimeter.e2e-spec.ts`.

### ADM-17 — Lister et rechercher les acteurs (admin) ✅

- **Datafeature** : un acteur de test créé via l'API (nettoyé en fin de test).
- **Action** : Administration → Utilisateurs → Gestion des acteurs → rechercher l'acteur par email.
- **Résultat attendu** : `admin-actors-table` affiche l'acteur correspondant à la recherche.

### ADM-18 — Modifier un acteur unique (admin) ✅

- **Datafeature** : un acteur de test créé via l'API (nettoyé en fin de test).
- **Action** : Administration → Utilisateurs → Gestion des acteurs → rechercher l'acteur → `admin-actor-edit-btn`
  → modifier le nom dans le formulaire → enregistrer.
- **Résultat attendu** : toast « Acteur mis à jour avec succès ».

### ADM-19 — Supprimer un acteur unique (admin) ✅

- **Datafeature** : un acteur de test créé via l'API.
- **Action** : Administration → Utilisateurs → Gestion des acteurs → rechercher l'acteur → `admin-actor-delete-btn`
  → confirmer dans le modal de suppression.
- **Résultat attendu** : toast « Acteur supprimé avec succès » ; l'acteur disparaît de
  `admin-actors-table`.

### ADM-20 — Modifier tous les acteurs par email (admin) ✅

- **Datafeature** : deux acteurs avec le même email dans deux applications différentes, créés via l'API
  (nettoyés en fin de test).
- **Action** : Administration → Utilisateurs → Gestion des acteurs → rechercher par email →
  `admin-actor-edit-all-btn` → modifier le prénom dans le modal bulk → enregistrer.
- **Résultat attendu** : toast « N acteur(s) mis à jour avec succès ».

### ADM-21 — Supprimer tous les acteurs par email (admin) ✅

- **Datafeature** : deux acteurs avec le même email dans deux applications différentes, créés via l'API
  (nettoyage résiduel en fin de test).
- **Action** : Administration → Utilisateurs → Gestion des acteurs → rechercher par email →
  `admin-actor-delete-all-btn` → confirmer dans le modal de suppression bulk.
- **Résultat attendu** : toast « N acteur(s) supprimé(s) avec succès » ; l'email disparaît de
  `admin-actors-table`.

### ADM-22 — Cycle de vie d'une direction métier ✅

- **Datafeature** : nettoyage préalable des libellés de test via l'API (idempotence).
- **Action** : Administration → Utilisateurs → Directions métier → `admin-create-business-division-btn`
  → saisir le nom → enregistrer → rechercher (`admin-business-division-search`) → modifier via
  `admin-business-division-edit-btn` → supprimer via `admin-business-division-delete-btn` + confirmation.
- **Résultat attendu** : toasts « Direction métier créée / mise à jour / supprimée avec succès » ;
  la ligne apparaît puis disparaît de `admin-business-divisions-table`. Un doublon de nom est refusé
  avec le message « Une direction métier existe déjà avec ce nom. ».

### ADM-23 — Rattacher une direction métier à une organisation ✅

- **Datafeature** : une organisation de test créée via l'API et une direction métier créée via l'onglet
  (nettoyées en fin de test).
- **Action** : Administration → Utilisateurs → Gestion des organisations → rechercher l'organisation →
  `admin-organization-edit-btn` → choisir la direction métier dans
  `organization-business-division-select` → enregistrer ; puis rouvrir et sélectionner
  « Aucune direction métier » pour détacher.
- **Résultat attendu** : toast « Organisation mise à jour avec succès » ; la colonne « Direction métier »
  de `admin-organizations-table` affiche le nom de la direction, puis « - » après détachement.

### ADM-24 — Accepter une suggestion de corrélation

- **Datafeature** : seed QA, paire `QA-CORRELATION-<NAVIGATEUR>-ACCEPT-PORTAIL(S)` avec labels
  proches et une donnée partagée. Une paire distincte existe pour Chromium, Firefox et WebKit.
- **Action** : admin global → tuile « Campagnes » → « Revue datasteward » → retrouver la paire,
  vérifier ses signaux → Accepter → Confirmer → consulter les deux fiches, onglet Relations.
- **Résultat attendu** : toast d'acceptation, une seule suggestion acceptée avec auteur/date de
  revue, une seule relation « Est corrélée à » sur chaque fiche. Le graphe comporte les deux
  applications et une arête en tirets sans flèche. La légende de corrélation masque puis rétablit
  cette arête.
- **Nettoyage** : remise en attente de cette seule paire et suppression de sa relation et des
  deux traces d'acceptation, y compris après un échec du scénario.

### ADM-25 — Rejeter une corrélation et relancer la détection

- **Datafeature** : paire `QA-CORRELATION-<NAVIGATEUR>-REJECT-PORTAIL(S)`. La préparation enlève
  sa suggestion, afin que le parcours vérifie aussi sa création par la vraie détection.
- **Action** : admin global → « Revue datasteward » → Lancer la détection → retrouver la paire →
  Rejeter → Confirmer → relancer la détection → filtrer les suggestions rejetées.
- **Résultat attendu** : la première détection produit une suggestion avec une donnée partagée.
  Après rejet, aucune relation n'apparaît sur les deux fiches ni dans leur graphe. La seconde
  détection conserve l'unique suggestion rejetée, son identifiant, son auteur et sa date de revue ;
  aucune suggestion en attente n'est recréée pour cette paire.
- **Nettoyage** : remise en attente de la seule paire QA utilisée ; aucune revue métier hors
  fixture n'est effacée.

### ADM-26 — Afficher la corrélation pré-acceptée du seed QA

- **Datafeature** : paire `QA-CORRELATION-<NAVIGATEUR>-ACCEPTED-PORTAIL(S)`, déjà acceptée, une
  donnée partagée et une seule relation canonique. Les identifiants fixes rendent le seed rejouable.
- **Action** : consulter les deux fiches puis le graphe des relations.
- **Résultat attendu** : une unique suggestion acceptée et une unique relation « Est corrélée à »
  de chaque côté ; le graphe et sa légende représentent une arête symétrique en tirets.

Les trois cas sont automatisés dans `e2e/tests/correlations.spec.ts`. Le job **Correlation E2E**
applique le seed QA deux fois puis rejoue chaque cas deux fois, sans retries. En local, sur une
stack dédiée et migrée, appliquer le seed principal puis deux fois `pnpm db:seed:qa`, puis lancer
deux fois `pnpm --dir e2e test:e2e tests/correlations.spec.ts --project=chromium --workers=1 --retries=0`.
Les variables `E2E_BASE_URL`, `API_BASE_URL` et `E2E_DATABASE_URL` doivent viser cette même stack.
Le nettoyage global des autres specs n'est pas élargi : seules les paires réservées au scénario
sont remises en état. Les exécutions d'un même navigateur sur une même base restent séquentielles.
