# Recette des habilitations par rôle fonctionnel (#3437)

Ce protocole complète le [guide d’administration](./07-fonctionnalites.md) et
la [description des droits effectifs](./06-permissions-et-securite.md). Il couvre
les treize premiers parcours, la modification groupée des permissions (#3638 et #3639) et la gestion des rattachements (#3640).

Les sections US-14 et US-20 complètent ces contrôles pour le périmètre des applications et la navigation dans l’administration.

## Préparer la recette

Utiliser des données fictives sur une base isolée. Préparer un administrateur
global, un lecteur, deux applications A et B et un rôle partagé entre deux types
d’acteurs. Garder un troisième type associé à un autre rôle comme témoin. Pour
le contrôle de portée, vérifier que le lecteur ne reçoit aucun droit d’écriture
par une autre source. Utiliser une **copie distincte avant migration** pour #3484.

Dans **Administration → Droits**, partir des onglets **Types de
rôles**, **Types d’acteurs**, **Matrice des permissions** et **Diagnostic des droits**. Consigner la
version, les profils, les actions et les résultats sans exporter de données
personnelles ni de jetons.

## Parcours et résultats attendus

| Ticket | Action                                                                                                                            | Résultat à contrôler                                                                                                                                                              |
| ------ | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #3474  | Ouvrir la liste puis le rôle partagé. Réessayer avec le lecteur.                                                                  | Deux types sont rattachés. Le détail donne le code, le libellé, la description et les droits. Le lecteur ne peut pas ouvrir l’administration.                                     |
| #3475  | Créer un rôle sans description, le rouvrir et réutiliser son code.                                                                | Aucun rattachement ni droit initial. Le doublon est signalé et l’API répond 409.                                                                                                  |
| #3476  | Modifier le libellé et la description du rôle partagé, puis recharger.                                                            | Les nouvelles valeurs persistent. Le code, les deux rattachements et les droits restent identiques.                                                                               |
| #3477  | Annuler puis confirmer la suppression du rôle libre. Tenter de supprimer le rôle partagé.                                         | Le rôle libre disparaît seulement après confirmation. Le refus de suppression du rôle partagé indique les deux types concernés.                                                   |
| #3478  | Retirer l’écriture sur la conformité au rôle partagé. Vérifier l’aperçu puis enregistrer.                                         | Seuls les deux types concernés sont annoncés. Après rechargement, ils passent à la lecture seule et le type témoin reste inchangé.                                                |
| #3479  | Créer un type d’acteur. Essayer de valider sans rôle puis sélectionner un rôle.                                                   | La validation reste bloquée sans rôle. Les droits affichés avant enregistrement correspondent au rôle retrouvé après réouverture.                                                 |
| #3480  | Prévisualiser le passage du rôle conformité au rôle technologies. Annuler puis recommencer et confirmer.                          | L’aperçu distingue gains, pertes et affectations. L’annulation conserve l’ancien rôle. La confirmation remplace les droits.                                                       |
| #3481  | Cliquer sur un type sous son rôle. Suivre deux fois le lien vers le rôle en revenant à la matrice entre les visites.              | La matrice héritée est en lecture seule. Le bon rôle s’ouvre à chaque visite. Échap ferme la fiche et rend le focus au titre de l’onglet.                                         |
| #3482  | Affecter le lecteur comme RSSI sur A. Modifier une conformité sur A puis essayer sur B, dans l’interface et par API.              | La modification persiste sur A. Sur B, le bouton est désactivé, le PATCH renvoie 403 et la valeur initiale est conservée.                                                         |
| #3483  | Sur A, cumuler deux fonctions donnant la lecture de la conformité. Retirer celle qui donne aussi l’écriture sur les technologies. | Le droit commun n’apparaît qu’une fois. Après rechargement, la lecture reste disponible et l’écriture sur les technologies disparaît.                                             |
| #3484  | Suivre la [procédure de migration et de retour arrière](./operations-migration-roles.md) sur la copie dédiée.                     | Aucun écart de droits pour l’acteur et le profil par défaut. Les affectations sont conservées. Le retour restaure les rattachements initiaux et refuse d’effacer un rôle modifié. |
| #3485  | Modifier un droit puis réaffecter un type d’acteur. Ouvrir l’historique de la matrice.                                            | Les deux événements indiquent chacun l’auteur, la date, l’objet et les valeurs avant et après.                                                                                    |
| #3486  | Diagnostiquer un droit individuel également accordé par un rôle sur A. Sélectionner B, sans affectation ni indice de qualité.     | Sur A, les deux sources sont visibles. Sur B, seule la source individuelle reste. Les résultats sont en lecture seule.                                                            |

Pour #3486, le jeu de test reproduit une permission individuelle historique
`ComplianceWrite` en base. Le formulaire actuel ne permet pas de l’attribuer
individuellement. Ne pas élargir les droits délégables pour préparer le test.

## US-14 — Vérifier le périmètre des applications

Préparer un administrateur limité à `/A`. Rattacher une fiche à `/A` par un
acteur, une deuxième à `/A/Service` et une troisième par une direction métier
liée à `/A`. Placer deux fiches témoins dans `/B` et `/AB`. Relever les
identifiants et les indicateurs avec l’administrateur global, puis changer
de profil dans le même navigateur.

1. **Recherche et périmètre (CA14.1, 2, 8 et 10).** Vérifier que le bandeau
   indique `/A` et que seules les trois premières fiches sont accessibles.
   Rechercher le libellé exact d’un témoin, changer le tri, les filtres et la
   page. Le total de cette recherche reste nul. Revenir au compte global et
   vérifier que les deux témoins réapparaissent.
2. **Accès direct (CA14.3).** Avec le profil limité, ouvrir le lien enregistré
   d’une fiche témoin. Vérifier le refus sans affichage des données précédentes.
   L’API répond 403 pour la lecture, les permissions, la modification et
   l’export individuel. Vérifier avec le compte global que la fiche est intacte.
3. **Portefeuille et TIME (CA14.4 à 6).** Comparer les lignes, les points du
   diagramme et les compteurs aux valeurs des seules fiches visibles. Tester
   une autre campagne. Pour l’indice de qualité, comparer la moyenne du jour
   aux fiches visibles et vérifier qu’une période passée ne montre aucun
   relevé global.
4. **Exports (CA14.7).** Ouvrir les fichiers Excel et HTML ainsi que les
   exports de dette technique et de fin de vie avec les permissions requises.
   Comparer les fiches et les totaux à la vue filtrée. Rechercher aussi les
   identifiants et libellés des témoins dans les relations exportées.
5. **Liens et signalements (CA14.9).** Relier une fiche visible à un témoin,
   créer un signalement sur chaque fiche et déplacer une fiche suivie hors
   de `/A`. Vérifier que les relations, signalements et notifications ne
   révèlent plus les fiches hors périmètre. Vérifier que le compte limité
   ne peut pas ouvrir la gestion globale des corrélations.
6. **Données partagées et campagnes (CA14.3, 6 et 10).** Associer un même
   tag et une même donnée à une fiche visible et à un témoin. Vérifier le
   compteur du tag, les sources et les usages de la donnée. Le compte limité
   ne peut ni rattacher le témoin ni effacer le lien masqué. Avec la capacité
   de gestion des campagnes, consulter une campagne déjà envoyée aux deux
   fiches. Contrôler les cibles, la progression et le bilan du sponsor dans
   la boîte de test. Seule la fiche visible doit contribuer aux résultats.

## Matrice par rôle · [#3638](https://github.com/dnum-mi/referentiel-applications/issues/3638)

- [ ] Avec un administrateur global, retrouver SSI (RSSI et CSN), Architecte et un rôle libre. Vérifier les dix domaines. Le rôle libre créé sans droit n’affiche aucune lecture propre, même sur les informations générales et les données.
- [ ] Vérifier que les listes où la lecture est obligatoire ne proposent ni **Rien** ni **Choisir**. Dans **Signalements**, vérifier que **Publication** seule est distincte de **Lecture et publication** et que **Gestion** accorde les trois droits. Annuler.
- [ ] Passer d’**Écriture** à **Lecture** au clavier dans les listes Conformités de SSI et Hébergements d’Architecte. Vérifier les deux mentions **Modifié**, le compteur et la conservation d’une éventuelle écriture seule sur un autre domaine.
- [ ] Choisir **Enregistrer**. Seules les deux modifications doivent apparaître avec les types concernés. Vérifier qu’aucun changement n’est encore appliqué.
- [ ] Revenir à la saisie puis annuler. Recharger la page et retrouver les deux autorisations d’écriture et le rôle témoin inchangé.
- [ ] Vérifier que l’administrateur de périmètre ne voit pas l’onglet et que l’API refuse la lecture de la matrice par rôle (403).

## Confirmation groupée · [#3639](https://github.com/dnum-mi/referentiel-applications/issues/3639)

Utiliser deux sessions d’administration globale sur une base de recette.

- [ ] Dans la première session, passer les conformités de SSI et les hébergements d’Architecte d’**Écriture** à **Lecture**. Choisir **Enregistrer**. Vérifier les deux différences, les trois types SSI (RSSI, CSN, AQSSI) et les deux types Architecte (technique et fonctionnel). MOA reste hors de l’aperçu.
- [ ] Dans la seconde session, rattacher un quatrième type à SSI. Dans la première, choisir **Confirmer les modifications**. Vérifier que la confirmation est suspendue et que le nouvel aperçu cite les six types. Dans la seconde session, vérifier que les deux droits d’écriture sont intacts et que le journal ne contient aucune modification de droits pour ce lot.
- [ ] Confirmer l’aperçu actualisé. Ouvrir les six types pour contrôler leurs droits hérités. Vérifier que MOA est inchangé. Dans **Voir l’historique**, vérifier une entrée par rôle modifié avec la date, l’auteur et le passage de l’écriture de **Oui** à **Non**.
- [ ] Refaire l’essai sur un seul rôle en modifiant ses droits dans la seconde session. Vérifier que la première session demande une nouvelle confirmation pour les différences restantes.
- [ ] Préparer une modification du profil par défaut. Vérifier que l’aperçu mentionne les utilisateurs sans affectation. Fermer avec Échap, puis annuler et vérifier qu’aucun droit n’a changé.

## Rattachement des types d’acteurs · [#3640](https://github.com/dnum-mi/referentiel-applications/issues/3640)

- [ ] Dans **Types d’acteurs**, ouvrir **Droits hérités** pour RSSI. Vérifier que les droits proviennent de SSI, sont en lecture seule et que le lien place le focus sur SSI dans la matrice.
- [ ] Dans **Types de rôles**, consulter SSI puis choisir **Modifier les permissions**. Vérifier que la même ligne s’ouvre sans modification en attente.
- [ ] Revenir dans **Types d’acteurs**. Pour RSSI, choisir **Modifier le rôle**, puis Architecte. Vérifier les gains, les pertes et les affectations avant de confirmer.
- [ ] Vérifier que RSSI hérite des droits d’Architecte, que CSN et AQSSI restent sur SSI et que les permissions des deux rôles sont intactes. Dans la matrice, ouvrir **Voir l’historique** et retrouver le changement de RSSI, son auteur et sa date.
- [ ] Simuler une erreur de relecture après confirmation. Les données incertaines doivent disparaître. **Réessayer** doit afficher le nouveau rattachement sans deuxième écriture.
- [ ] Avec un administrateur de périmètre, vérifier que **Gestion des acteurs** reste accessible et que **Types d’acteurs** est inaccessible, y compris par lien direct.

## Gestion des types d’acteurs · [#3644](https://github.com/dnum-mi/referentiel-applications/issues/3644)

- [ ] Dans **Types d’acteurs**, créer un type de recette associé à SSI. Comparer les droits affichés avant validation avec **Droits hérités** après création.
- [ ] Affecter ce type à une personne ou à un groupe sur une application de recette. Modifier son libellé et sa description. Vérifier le nouveau libellé dans la matrice, l’affectation sur l’application et les droits hérités de SSI.
- [ ] Choisir **Supprimer** pour le type utilisé et vérifier que le message explique comment lever le blocage. Vérifier aussi la protection du type par défaut.
- [ ] Retirer l’affectation de recette. Annuler la suppression au clavier, puis la confirmer. Vérifier que seul le type de recette disparaît de la liste et de la matrice, que SSI conserve ses droits et que l’historique indique la fin du rattachement.

## Réaffectation collective des acteurs

- [ ] Préparer deux types de recette et affecter une personne et un groupe au premier. Ouvrir **Réaffecter** puis vérifier le nombre d’affectations, les applications et les droits gagnés ou perdus. Annuler et vérifier que les deux fiches sont intactes.
- [ ] Rattacher la même personne au second type sur la même application. Vérifier le blocage, puis retirer le doublon. Modifier une affectation depuis une autre session après l’aperçu et vérifier que la confirmation est refusée.
- [ ] Confirmer à partir d’un aperçu à jour et vérifier les nouveaux types dans **Gestion des acteurs** et sur les applications. Le type source affiche zéro affectation. Consulter le journal des habilitations.
- [ ] Depuis **Supprimer** sur le type utilisé, choisir **Réaffecter les acteurs** et revenir au premier type. Cocher la suppression du type d’origine, prévisualiser et confirmer au clavier. Vérifier la disparition du seul type vidé et la conservation des deux rôles.

Les tests Chromium sur données simulées se lancent depuis `frontend/` avec `pnpm test:browser:accessibility rolePermissionsMatrix.spec.ts actorTypes.spec.ts`.

## US-20 — Séparer « Utilisateurs » et « Droits » · [#3646](https://github.com/dnum-mi/referentiel-applications/issues/3646)

- [ ] Avec un administrateur global, parcourir **Utilisateurs** puis **Droits** au clavier. Vérifier l’[ordre des huit onglets](./07-fonctionnalites.md#9-administration) et les groupes **Campagnes** et **Gestion**. Avec le lecteur d’écran, contrôler le nom et l’état du bouton actif et de l’onglet sélectionné. Vérifier que le focus reste visible.
- [ ] Ouvrir `/administration?tab=tab-permission-diagnostic`, puis recharger. **Droits** et **Diagnostic des droits** restent sélectionnés. Sur petit écran, vérifier que l’onglet actif est visible sans faire défiler la barre ni utiliser le clavier. Choisir **Utilisateurs**, puis utiliser le bouton de retour du navigateur pour retrouver le diagnostic.
- [ ] Depuis la fiche d’un rôle, choisir **Modifier les permissions**. Refaire le parcours depuis **Droits hérités** d’un type d’acteur rattaché à ce rôle. Dans les deux cas, vérifier que **Droits** reste actif et que **Matrice des permissions** s’ouvre sur la ligne de ce rôle.
- [ ] Avec un administrateur de périmètre sans délégation de campagne, vérifier que seul **Utilisateurs** apparaît, avec **Gestion des utilisateurs** et **Gestion des acteurs**. Ouvrir le lien du diagnostic et vérifier que ni le groupe **Droits** ni les données du diagnostic ne s’affichent.

## Rejouer les contrôles

Avec le backend, le frontend, PostgreSQL et Keycloak de test configurés comme
en CI, activer `AUTH_LEVEL_MODE=enforce` sur le backend. Vérifier que le
navigateur, l’API et les fixtures utilisent tous la même copie isolée.
La suite Playwright nettoie les données de test préfixées `E2E`. Depuis `e2e/`,
exécuter les parcours séquentiellement sur Chromium, Firefox et WebKit.

```sh
pnpm test:e2e tests/administration-referentiels.spec.ts --grep 'US-20|ADM-16' --workers=1
pnpm test:e2e tests/role-types.spec.ts tests/actor-type-role.spec.ts \
  tests/actor-role-reassignment.spec.ts tests/role-audit-diagnostic.spec.ts \
  tests/functional-role-inheritance.spec.ts tests/permissions.spec.ts \
  tests/scope-acteurs.spec.ts tests/time.spec.ts --workers=1
```

La suite regroupe plusieurs tickets dans un même scénario et vérifie aussi
les accès refusés et l’authentification forte. Pour #3484, les tests PostgreSQL
complètent la répétition de la migration sur une copie sauvegardée. Conserver
les rapports avant, après et au retour avec les résultats de la recette.

## US-22 — Vérifier « Mes applications » · [#3648](https://github.com/dnum-mi/referentiel-applications/issues/3648)

Préparer un administrateur de `TOTO/TUTU` dont l’organisation personnelle est
`TOTO/AUTRE`, un lecteur de `TOTO/TUTU/Service` et un administrateur global.
Utiliser un catalogue de six fiches. Le tableau donne les résultats avec **Mes applications** activé.

| Fiche | Données de recette                                                                                 | Admin de TOTO/TUTU | Admin global |
| ----- | -------------------------------------------------------------------------------------------------- | ------------------ | ------------ |
| A     | Acteur de `TOTO/TUTU` et affectations individuelles de l’administrateur de périmètre et du lecteur | Une fois           | Une fois     |
| B     | Autre personne de `TOTO/TUTU` avec « Rattaché(e) » à « Non »                                       | Oui                | Oui          |
| C     | Acteur de groupe de `TOTO/TUTU/Service`                                                            | Oui                | Oui          |
| D     | Direction métier liée à `TOTO/TUTU` uniquement                                                     | Oui                | Oui          |
| E     | Acteur de groupe de `TOTO/TUTU2` uniquement                                                        | Non                | Oui          |
| F     | Affectation individuelle de l’administrateur de périmètre dans `TOTO/AUTRE`                        | Oui                | Oui          |

1. **Administrateurs.** Sans autre critère, activer puis désactiver **Mes applications**. Vérifier **6/6 → 5/6 → 6/6** pour l’administrateur de périmètre. Le filtre retient A, B, C, D et F sans modifier les droits sur les fiches. L’administrateur global conserve les six fiches. Comparer les identifiants de toutes les pages aux exports Excel et HTML.
   - **Groupe hors périmètre.** Avec le compte global, retirer l’affectation individuelle sur F, puis ajouter un acteur de groupe de `TOTO/AUTRE` sur F. Après chaque opération, actualiser la liste filtrée de l’administrateur de périmètre. F disparaît puis réapparaît, E reste absente. Rétablir les affectations initiales.
2. **Lecteur.** Activer le filtre et vérifier qu’il retrouve uniquement A par son adresse e-mail et C par son groupe.
3. **Rôle réduit.** Ajouter sur E un acteur individuel sans organisation avec l’adresse du lecteur. En session directe, le lecteur voit A, C et E. Tester séparément l’impersonation du lecteur par l’administrateur de périmètre et une requête du lecteur via un service administrateur de `TOTO/TUTU` en mode `delegated`. Dans les deux cas, seules A et C apparaissent.
4. **Combinaison des filtres.** Avec l’administrateur de périmètre, rechercher un mot présent sur toutes les fiches sauf C et sélectionner un statut commun à toutes sauf B. Activer **Mes applications**, sauvegarder puis réappliquer les filtres. Vérifier A, D et F avec `myApplications=true` dans l’URL. Désactiver le filtre et retrouver A, D, E et F sans perdre le mot, le statut ni le tri.
5. **TIME.** Renseigner les trois maturités des six fiches pour une même campagne. Avec le filtre actif, vérifier que les points correspondent aux fiches du tableau pour chaque administrateur.
6. **Aide sur ordinateur et mobile.** Pour chaque profil, ouvrir les deux aides avec les icônes « ? » à côté des filtres, au clavier puis au toucher. Vérifier que les interrupteurs et l’URL restent inchangés.
   - **Mes applications** (lecteur) — « Inclut les applications où vous êtes acteur à titre individuel ou via un groupe. »
   - **Mes applications** (administrateur de périmètre) — « Les applications dont vous êtes acteur ou administrateur dans votre périmètre. »
   - **Mes applications** (administrateur global) — « Inclut toutes les applications auxquelles vous avez accès. »
   - **Mes abonnements** (tous les profils) — « Affiche uniquement les applications auxquelles vous êtes abonné. »
