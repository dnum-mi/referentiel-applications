# Technologies : comprendre et demander ses droits

Ce guide explique les accès à l'onglet **Technologies** d'une fiche, à la page
**Technologies** et aux exports Excel. Il décrit le comportement de la version de
référence indiquée dans la [vérification technique](#vérification-technique).

## Choisir l'accès nécessaire

Trois accès sont distincts :

- **Lire ou modifier la fiche d'une application** dépend des droits sur cette
  application. Le droit de lecture s'appelle `TechnologyRead`, celui de
  modification `TechnologyWrite`.
- **Consulter la page Technologies** dépend de la capacité **Consulter les
  technologies** (`TechnologyList`), du rôle et du périmètre du compte.
- **Exporter en Excel** demande la capacité **Exporter les données**
  (`DataExport`), en plus des conditions propres au parcours choisi.

L'accès à la page Technologies n'accorde pas le droit de modifier une fiche.
Inversement, lire une fiche ne donne pas automatiquement accès à la page
Technologies.

## Matrice des accès

Les noms de rôle affichés dans RefApp sont **Utilisateur** (`VISITOR`), **Lecture
totale** (`READER`), **Écriture totale** (`CONTRIBUTOR`) et **Administrateur**
(`ADMIN`). Malgré les libellés « totale », un périmètre peut limiter les droits
de lecture ou d'écriture du rôle.

| Action                                                       | Profil et droits nécessaires                                                                     | Périmètre appliqué                                                                                               | Attribution                                                                                                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lire les technologies d'une fiche                            | `TechnologyRead` sur l'application                                                               | Application concernée                                                                                            | Par le rôle Lecture totale, Écriture totale ou Administrateur dans son périmètre ; ou par la matrice du type d'acteur applicable                  |
| Ajouter, modifier ou supprimer une technologie               | `TechnologyWrite` sur l'application ; `TechnologyRead` permet d'ouvrir l'onglet dans l'interface | Application concernée                                                                                            | Par le rôle Écriture totale ou Administrateur dans son périmètre ; ou par la matrice du type d'acteur applicable                                  |
| Consulter la page Technologies                               | Rôle Lecture totale, Écriture totale ou Administrateur **et** `TechnologyList`                   | Périmètre fonctionnel du compte, ou tout le référentiel s'il n'en possède pas                                    | Automatique pour Administrateur ; capacité attribuée individuellement par un administrateur global pour Lecture totale ou Écriture totale         |
| Exporter depuis la page Technologies                         | Conditions d'accès à cette page **et** `DataExport`                                              | Même périmètre et mêmes filtres que la page, sur toutes les pages de résultats                                   | `DataExport` automatique pour Administrateur ; attribution individuelle par un administrateur global pour les autres profils autorisés            |
| Exporter les technologies depuis la recherche d'applications | `DataExport` ; `TechnologyRead` sur chaque fiche pour inclure ses technologies                   | Applications autorisées correspondant à la recherche ; technologies masquées si leur lecture n'est pas autorisée | `DataExport` automatique pour Administrateur ou attribuée individuellement par un administrateur global ; lecture par le rôle ou le type d'acteur |

Un compte Utilisateur peut lire ou modifier les technologies d'une fiche si son
type d'acteur lui donne les droits correspondants. Il ne peut pas consulter la
page Technologies, même si `TechnologyList` figure sur son compte.

Les droits d'acteur peuvent venir d'un rattachement individuel, d'un acteur de
groupe dont relève l'utilisateur ou de la configuration du type d'acteur par
défaut. Leur contenu est défini par la matrice, pas par le seul nom « MOE »,
« RSSI » ou « TMA ». `TechnologyWrite` et `TechnologyRead` sont deux droits
distincts dans cette matrice : pour utiliser la modification dans l'interface,
les deux doivent être présents.

## Comprendre le périmètre

L'**organisation de rattachement** décrit l'appartenance de la personne. Le
**périmètre fonctionnel** détermine sur quelles applications les droits de son
rôle s'appliquent. Ces deux informations peuvent être différentes.

Pour la page Technologies, une application appartient au périmètre si au moins
un de ses acteurs ou une de ses directions métier est rattaché à l'organisation
du périmètre ou à un de ses descendants. Une application partagée avec une autre
organisation reste donc visible si elle relève aussi du périmètre autorisé.

Une recherche, un filtre d'organisation ou l'option **Toutes les technologies**
ne peut pas élargir ce périmètre. Un périmètre renseigné mais inexploitable
provoque un refus ; il n'est pas considéré comme une autorisation globale.

Sur une fiche, un droit d'acteur peut autoriser l'accès à une application
extérieure au périmètre du rôle. Cet accès ponctuel **n'ajoute pas** l'application
à la page Technologies ni à son export.

## Quatre exemples

1. **Lecture d'une fiche.** Camille a le rôle Lecture totale avec un périmètre
   couvrant la direction A. Elle consulte les technologies d'une application de
   cette direction. Sans `TechnologyList`, elle n'accède pas à la page
   Technologies.
2. **Modification autorisée.** Le type d'acteur de Sam lui donne
   `TechnologyRead` et `TechnologyWrite` sur une application. Il ouvre son onglet
   Technologies et modifie une version, même avec le rôle Utilisateur. Ces droits
   ne lui permettent pas de modifier les autres applications.
3. **Accès refusé.** Alex a le rôle Lecture totale et `TechnologyList`, sans
   `DataExport`. Il consulte la page Technologies, mais ne peut pas en exporter
   le contenu. Ajouter `TechnologyWrite` sur une fiche ne lui donnerait pas cette
   capacité d'export.
4. **Application hors périmètre.** Nora consulte la page Technologies pour la
   direction A. Elle est aussi actrice avec `TechnologyRead` sur une application
   de la direction B. Elle peut ouvrir les technologies de cette fiche, mais
   cette application n'apparaît ni dans sa page Technologies ni dans l'export de
   cette page. Un filtre ciblant B ne change pas ce résultat.

## Demander un accès ou sa modification

1. Préciser le besoin : lire une fiche, la modifier, consulter plusieurs
   applications ou exporter. Indiquer les applications concernées, l'organisation
   et la raison de la demande.
2. Ouvrir **Mon profil** et consulter l'administrateur à contacter. Une fiche avec
   un accès partiel peut également proposer un administrateur à contacter pour
   cette application. Si aucun contact n'est proposé, utiliser **Contacter
   l'équipe**.
3. Adresser la demande à cet interlocuteur. Pour un droit sur une fiche, préciser
   le type d'acteur attendu ; une personne habilitée à modifier les acteurs peut
   effectuer le rattachement. Si la matrice du type doit changer, demander une
   revue de cette matrice, car la modification concerne tous les acteurs de ce
   type.
4. Pour **Consulter les technologies**, **Exporter les données** ou un changement
   de capacités individuelles, demander le traitement par un **administrateur
   global**. Un administrateur de périmètre ne peut pas modifier ces capacités.
   L'accès transverse nécessite également un rôle Lecture totale, Écriture
   totale ou Administrateur adapté au besoin.
5. Après attribution, actualiser la page et vérifier l'accès demandé, ainsi qu'une
   application extérieure au périmètre lorsqu'il en existe une. En cas de refus,
   transmettre à l'administrateur le parcours, l'application et le message
   observé, sans joindre de jeton d'authentification.

Une demande n'accorde pas automatiquement un accès. Ce guide identifie les
interlocuteurs et pouvoirs techniques ; le circuit d'approbation métier et le
responsable nommé sont à confirmer par les responsables de la fonctionnalité.

## Changement de rôle, retrait de droit et refus

- Le retrait de `TechnologyList` supprime l'accès transverse d'un lecteur ou
  contributeur. Il ne retire pas ses droits sur les fiches.
- Un administrateur conserve `TechnologyList` et `DataExport` par son rôle, même
  si ces capacités ne figurent pas dans ses permissions supplémentaires.
- Une rétrogradation d'Administrateur vers Lecture totale ou Écriture totale
  retire les capacités automatiques. Une attribution individuelle conservée peut
  maintenir une capacité ; il faut donc examiner aussi les permissions
  supplémentaires.
- Le retrait d'un droit d'acteur ne supprime l'accès à une fiche que si aucune
  autre source ne le donne encore, par exemple le rôle ou un acteur de groupe.
- Un changement de périmètre modifie la sélection transverse. Les filtres et les
  identifiants déjà connus ne contournent pas les contrôles du serveur.
- Un refus d'authentification forte doit être traité avec le parcours de
  reconnexion affiché. Une capacité supplémentaire ne remplace pas ce prérequis.

## Utiliser l'API avec les mêmes droits

Les chemins ci-dessous sont relatifs au préfixe `/api/v2`. Une connexion à
l'interface ne dispense pas l'API de vérifier les droits.

| Requête                                                                                                             | Autorisation                                                                          |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `GET /applications/:applicationId/technologies` et `GET /applications/:applicationId/technologies/eol-products`     | `TechnologyRead` sur cette application                                                |
| `POST /applications/:applicationId/technologies`, `PATCH` ou `DELETE /applications/:applicationId/technologies/:id` | `TechnologyWrite` sur cette application                                               |
| `GET /technologies/end-of-life`                                                                                     | `TechnologyList`, rôle autorisé et périmètre fonctionnel                              |
| `GET /technologies/end-of-life/export`                                                                              | Conditions de la vue transverse **et** `DataExport`                                   |
| `GET /applications/export/excel`                                                                                    | `DataExport`, avec contrôle de `TechnologyRead` par application pour les technologies |

Un appel humain transmet son JWT dans `Authorization: Bearer …`. Un jeton API
utilise l'en-tête `x-refapp-token`. Les jetons personnels et de service ont leurs
propres limites de rôle, de périmètre et de validité. En mode de service
**délégué**, le JWT humain est également requis : seuls les droits communs à
l'humain et au service sont disponibles. Un jeton ne donne pas davantage de
droits que le principal effectif autorisé.

Pour diagnostiquer l'accès, `GET /users/me` expose le rôle, les capacités et le
périmètre effectifs ; `GET /applications/:applicationId/my-perms` expose les
droits sur une fiche. Un `401` signale un problème d'authentification ; un `403`
peut signaler un droit, un profil ou un périmètre insuffisant, ou une
authentification forte requise. Lire le message de réponse avant de demander une
modification de droits. Pour les modes et restrictions des jetons, voir
[Permissions et sécurité](./06-permissions-et-securite.md).

## Vérification technique

Référence : code `fbe9f68b`, examiné le 1er décembre 2026 pour
[#3229](https://github.com/dnum-mi/referentiel-applications/issues/3229).
Le contrôle documentaire consiste en une lecture croisée du code et des
scénarios de test ci-dessous ; il ne constitue pas un compte rendu de leur
exécution ni une recette de production.

| Règle confrontée au code                                                     | Implémentation                                                                                                                                                                                                                                                                                        | Scénarios de non-régression existants                                                                                                                       |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lecture et écriture sur une fiche ; indépendance de la capacité transverse   | [Contrôleur Technologies](../backend/src/technology/technology.controller.ts), [résolution des droits](../backend/src/common/service/check-permissions.service.ts), [onglets](../frontend/src/components/ApplicationOverview.vue), [édition](../frontend/src/components/technology/TechnologyTab.vue) | [Accès Technologies](../backend/tests/technology-access.e2e-spec.ts), [recherche et droits](../backend/tests/technology-search-permissions.e2e-spec.ts)     |
| Capacité, rôle, périmètre et retrait de droit pour la page Technologies      | [Rôles](../backend/src/permissions/role-to-permissions.ts), [contrôleur transverse](../backend/src/technology/end-of-life.controller.ts), [périmètre](../backend/src/technology/end-of-life.service.ts), [profil frontend](../frontend/src/stores/userStore.ts)                                       | [Accès Technologies](../backend/tests/technology-access.e2e-spec.ts), [service transverse](../backend/src/technology/end-of-life.service.spec.ts)           |
| Droits cumulés et données incluses dans les exports                          | [Contrôleur transverse](../backend/src/technology/end-of-life.controller.ts), [export du catalogue](../backend/src/applications/export.service.ts)                                                                                                                                                    | [Contrôleur transverse](../backend/src/technology/end-of-life.controller.spec.ts), [exports Technologies](../backend/tests/technology-export.e2e-spec.ts)   |
| Attribution des capacités par l'administrateur global et plafonds des jetons | [Administration des droits](../backend/src/user/scope-permission/scoped-permission.service.ts), [authentification](../backend/src/middlewares/auth.middleware.ts)                                                                                                                                     | [Administration de périmètre](../backend/tests/scoped-permission.service.spec.ts), [authentification déléguée](../backend/tests/delegated-auth.e2e-spec.ts) |

La note de l'[API](./05-api.md) qui annonçait la vue Technologies accessible à
tout utilisateur authentifié a été corrigée : cette vue exige bien
`TechnologyList` et un profil autorisé. Le résumé des permissions de rôle a aussi
été complété avec les droits Technologies réellement présents.

**Validation encore attendue :** relecture par les responsables fonctionnels et
techniques, confirmation du circuit de demande et de l'interlocuteur métier,
puis recette des exemples avec les profils représentatifs. La préparation de ce
guide ne clôt pas à elle seule le ticket #3229.
