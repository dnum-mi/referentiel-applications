# Recette des habilitations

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
   - **Mes applications** (administrateur de périmètre) — « Les applications dont vous êtes acteur ou que vous administrez dans votre périmètre. »
   - **Mes applications** (administrateur global) — « Inclut toutes les applications auxquelles vous avez accès. »
   - **Mes abonnements** (tous les profils) — « Affiche uniquement les applications auxquelles vous êtes abonné. »
