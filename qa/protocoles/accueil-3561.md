# Retrouver une application depuis deux points d’entrée

Le [ticket #3561](https://github.com/dnum-mi/referentiel-applications/issues/3561) reprend les deux pistes de la page 6 de l’audit ergonomique, point 3, et la proposition de la page 7 sur la place de la recherche.

## Préparer la séance

Utiliser le même compte connecté, le même appareil et une application connue de la personne, visible avec ses droits. Ouvrir chaque adresse sans filtre ni recherche préalable. Alterner l’ordre A puis B et B puis A entre les participants pour limiter l’effet d’apprentissage.

| Parcours | Page à ouvrir                                               | Ce que l’on compare                                                                                      |
| -------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| A        | [Applications](http://localhost:5173/recherche-application) | La personne arrive sur la liste. Elle peut consulter « Questions fréquentes » près du titre de la liste. |
| B        | [Accueil](http://localhost:5173/)                           | La personne voit une phrase de présentation, puis la recherche.                                          |

## Consigne à lire pour chaque essai

> Vous voulez consulter la fiche de [nom de l’application]. Montrez-moi comment vous la retrouvez à partir de cette page. Vous pouvez dire à voix haute ce que vous cherchez.

Ne pas indiquer où cliquer. Sur les deux parcours, arrêter l’essai quand la bonne fiche est ouverte ou quand la personne abandonne. Si elle demande de l’aide, noter ce qui la bloque avant de l’aider. Après les deux essais, demander « Sur quelle page aimeriez-vous arriver à votre prochaine connexion, et pourquoi ? »

## Vérifier le repérage de la recherche sur l’accueil (#3574)

Sur ordinateur et sur mobile, observer le premier geste avant de donner un indice. Noter si la personne utilise le champ, le bouton « Ouvrir la recherche » ou un autre chemin. Demander ensuite « Qu’est-ce qui vous a indiqué où commencer ? » et « Quelle information vous a manqué sur cette page ? ». Ne pas présenter les anciennes tuiles avant la fin de l’essai.

## Grille à remplir pendant la séance

Dupliquer les deux lignes par personne. Utiliser un identifiant anonyme. Noter la première action au clavier le cas échéant et distinguer la consultation de la FAQ d’une aide donnée par l’animateur.

| Participant et appareil | Ordre | Parcours | Premier clic ou touche | Résultat et chemin suivi | Hésitations | FAQ ou aide demandée |
| ----------------------- | ----- | -------- | ---------------------- | ------------------------ | ----------- | -------------------- |
|                         |       | A        |                        |                          |             |                      |
|                         |       | B        |                        |                          |             |                      |

## Décision à consigner dans #3561

Aucun retour utilisateur recueilli à ce stade. L’accueil reste la page par défaut pendant la comparaison.

- Pour chaque parcours, relever le nombre de fiches retrouvées sans aide, avec aide et d’abandons. Résumer les difficultés et les préférences exprimées.
- Consigner la décision de l’équipe Produit, sa date et les observations qui la justifient. Si les résultats ne permettent pas de trancher, indiquer ce qui reste à tester.
- Pour [#2966](https://github.com/dnum-mi/referentiel-applications/issues/2966), conserver le même comportement de recherche. Une suggestion ouvre la fiche. Une saisie validée par mots entiers ouvre la liste filtrable et partageable.
- Si A est retenu, prévoir l’arrivée sur Applications après connexion et identifier les informations de l’accueil à reprendre dans la FAQ. Si B est retenu, conserver l’introduction courte et la recherche dans le contenu de l’accueil. Consigner les observations sur les tuiles dans [#3574](https://github.com/dnum-mi/referentiel-applications/issues/3574).

## Contenus des anciennes tuiles

La variante B conserve uniquement la phrase d’introduction et la recherche pour le test de la page 6, point 4. La centralisation et la facilité d’accès étaient déjà illustrées par la recherche dans le catalogue. Les trois autres thèmes ne sont pas repris sur l’accueil.

Si le parcours A est retenu, utiliser les questions des participants pour décider si la FAQ doit expliquer comment consulter les dépendances dans « Relations », mettre à jour une fiche ou identifier les applications touchées par un incident. Éviter de recopier les cinq objectifs dans la FAQ.
