# Protocole de non-régression — Pages transverses (`TRV-`)

> Pages utilitaires & transverses : plan du site (`/plan-du-site`), accessibilité (`/accessibilite`)
> et page « 404 » (route inconnue), accès aux technologies. Cas légers de non-régression de la navigation. Utilisateur par
> défaut connecté : `admin` / `pass`.

| Légende           |                                                    |
| :---------------- | :------------------------------------------------- |
| **Automatisé** ✅ | `e2e/tests/transverse.spec.ts`                     |
| **Statut**        | 9 cas automatisés, TRV-09 à compléter manuellement |

---

### TRV-01 — Le plan du site se charge ✅

- **Datafeature** : aucune (session vierge).
- **Action** : ouvrir `/plan-du-site`.
- **Résultat attendu** : le titre « Plan du site » est visible et au moins un lien public est listé.

### TRV-02 — Un lien public du plan du site navigue vers sa page ✅

- **Datafeature** : aucune (session vierge).
- **Action** : sur le plan du site, cliquer le lien « Accessibilité » de la liste publique.
- **Résultat attendu** : navigation vers `/accessibilite`.

### TRV-03 — Le plan du site connecté liste l'espace connecté ✅

- **Datafeature** : session `admin`.
- **Action** : ouvrir `/plan-du-site` connecté.
- **Résultat attendu** : la section « Espace connecté » et ses liens protégés sont présents.

### TRV-04 — La page Accessibilité se charge ✅

- **Datafeature** : aucune (session vierge).
- **Action** : ouvrir `/accessibilite`.
- **Résultat attendu** : le titre « Accessibilité » est visible.

### TRV-05 — Une route inconnue affiche la page « non trouvée » ✅

- **Datafeature** : aucune (session vierge).
- **Action** : ouvrir une URL inexistante.
- **Résultat attendu** : la page « 404 » s'affiche (texte « 404 » / « introuvable »).

### TRV-06 — La page 404 ramène à l’accueil (connecté) ✅

- **Datafeature** : session `admin`.
- **Action** : sur la page 404, cliquer « Retour à l'accueil ».
- **Résultat attendu** : navigation vers `/` ; le titre « Le référentiel des applications » est visible.

### TRV-07 — La page Accessibilité affiche ses sections ✅

- **Datafeature** : aucune (session vierge).
- **Action** : ouvrir `/accessibilite`.
- **Résultat attendu** : les sections « Déclaration d'accessibilité » et « État de conformité » sont
  visibles.

### TRV-08 — La page « Technologies » liste les applications concernées, et toutes leurs technologies avec le filtre « Toutes » ✅

- **Datafeature** : session `admin` avec capacité `TechnologyList` accordée par le rôle, seed QA (`pnpm db:seed:qa`) — l'application `QA-EOL` porte une
  technologie dont la fin de vie est dépassée, une proche, une hors support actif, une saisie à la
  main, et une **saine** (Vue.js, aucune fin de vie connue).
- **Action** : ouvrir `/technologies` depuis le menu « Technologies » ; filtrer sur « Fin de vie
  dépassée », puis sur « Sortie du support actif », puis sur « Toutes les technologies (y compris à
  jour) » ; cliquer le nom d'une application de la liste.
- **Résultat attendu** : la page s'intitule « Technologies » (h1 aligné sur le menu, #2413) ; le filtre
  « Toutes les technologies (y compris à jour) » est sélectionné dès l'ouverture et la technologie
  saine Vue.js est visible. Le tableau liste les applications autorisées, avec leurs technologies (badge de
  statut, produit, version, date) ; le filtre de statut restreint la liste et le compteur de
  résultats est annoncé ; avec « Toutes les technologies », `QA-EOL` reste listée et sa technologie
  saine (Vue.js) apparaît dans le tableau, sans badge de gravité ; le lien ouvre l'onglet
  « Technologies » de la fiche.

### TRV-09 — La capacité et le périmètre bornent la vue Technologies (#2801)

- **Datafeature** : profils lecture et écriture avec puis sans capacité individuelle `TechnologyList` ;
  administrateurs sans capacité individuelle, avec un périmètre A puis sans périmètre. Applications rattachées à A, à un
  descendant, à une direction métier de A, à une organisation extérieure et à un faux préfixe de A. Comparer aussi les organisations `POLE_1` et `POLE-1` dans la liste et l’export.
- **Action** : ouvrir le menu, le plan du site et `/technologies` directement ; rechercher une
  application extérieure, filtrer sur son organisation puis paginer. Retirer une capacité individuelle,
  rétrograder un administrateur ou modifier le périmètre et actualiser les droits de la session.
- **Résultat attendu** : les administrateurs reçoivent automatiquement la capacité, avec ou sans
  périmètre. Les profils lecture et écriture sans capacité n'ont aucun accès ; l'API renvoie 403.
  Avec capacité et périmètre, seuls A et ses descendants sont retenus via les acteurs
  ou les directions métier. Sans périmètre, les trois profils voient toutes les applications
  éligibles. Les filtres et les compteurs n'élargissent pas les droits. Les anciennes données et
  réponses en attente ne réapparaissent pas après un changement de droits. Rétrograder un administrateur
  sans délégation individuelle retire l'accès ; modifier son périmètre restreint la vue.
- **Limites de cette version** : aucun accès pour `VISITOR` ; les droits d'acteur hors périmètre
  n'élargissent pas la vue. Les droits de l'onglet Technologies des fiches restent inchangés.

### TRV-10 — Accès au menu Technologies, révocation et journal d’audit (US-23) ✅

- **Datafeature** : Utiliser `QA-EOL`, un lecteur sans périmètre sous impersonation et l’administrateur du périmètre `TOTO`.
- **Action** : Accorder « Consulter les technologies » au lecteur, ouvrir la page par le menu et chercher `QA-EOL`.
  Retirer la capacité, puis ouvrir `/technologies` et `/fins-de-vie`. Consulter le journal en tant
  qu’administrateur global et refaire la recherche en tant qu’administrateur de `TOTO`.
- **Résultat attendu** : Le lecteur voit la technologie Vue.js de `QA-EOL` sans pouvoir exporter.
  Après révocation, les liens disparaissent du menu et du plan du site. Les deux URL ramènent à l’accueil
  avec le message « Accès interdit : vous ne disposez pas des droits nécessaires pour consulter les technologies de ce périmètre. »
  Le journal indique le lecteur, l’administrateur réel, la capacité et le périmètre global de la consultation.
  L’administrateur de `TOTO` obtient zéro résultat pour cette application extérieure.
