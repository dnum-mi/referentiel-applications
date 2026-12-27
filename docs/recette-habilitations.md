# Recette des habilitations par rôle fonctionnel (#3437)

Ce protocole complète le [guide d’administration](./07-fonctionnalites.md) et
la [description des droits effectifs](./06-permissions-et-securite.md). Il couvre
les treize premiers parcours, la modification groupée des permissions (#3638 et #3639) et la gestion des rattachements (#3640).

## Préparer la recette

Utiliser des données fictives sur une base isolée. Préparer un administrateur
global, un lecteur, deux applications A et B et un rôle partagé entre deux types
d’acteurs. Garder un troisième type associé à un autre rôle comme témoin. Pour
le contrôle de portée, vérifier que le lecteur ne reçoit aucun droit d’écriture
par une autre source. Utiliser une **copie distincte avant migration** pour #3484.

Dans **Administration → Utilisateurs & droits**, partir des onglets **Types de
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

Les tests Chromium sur données simulées se lancent depuis `frontend/` avec `pnpm test:browser:accessibility rolePermissionsMatrix.spec.ts actorTypes.spec.ts`.

## Rejouer les contrôles

Avec le backend, le frontend, PostgreSQL et Keycloak de test configurés comme
en CI, activer `AUTH_LEVEL_MODE=enforce` sur le backend. Vérifier que le
navigateur, l’API et les fixtures utilisent tous la même copie isolée.
La suite Playwright nettoie les données de test préfixées `E2E`. Depuis `e2e/`,
exécuter les parcours séquentiellement sur Chromium, Firefox et WebKit.

```sh
pnpm test:e2e tests/role-types.spec.ts tests/actor-type-role.spec.ts \
  tests/actor-role-reassignment.spec.ts tests/role-audit-diagnostic.spec.ts \
  tests/functional-role-inheritance.spec.ts tests/permissions.spec.ts --workers=1
```

La suite regroupe plusieurs tickets dans un même scénario et vérifie aussi
les accès refusés et l’authentification forte. Pour #3484, les tests PostgreSQL
complètent la répétition de la migration sur une copie sauvegardée. Conserver
les rapports avant, après et au retour avec les résultats de la recette.
