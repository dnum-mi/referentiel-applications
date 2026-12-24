# Reprise des habilitations par rôle (#3484)

La migration `20261211094500_migrate_actor_roles` crée un rôle par type d’acteur
sans rôle. Elle copie chaque booléen de la matrice historique, y compris ceux que
le moteur ignore. Un type sans matrice reçoit un rôle sans droit. Le type par
défaut reçoit un rôle système protégé de la suppression. Les rôles déjà rattachés
et les affectations d’acteurs restent inchangés.

Le [moteur d’héritage](./06-permissions-et-securite.md#51-types-de-rôles-fonctionnels-3437-3474-3475)
utilise le rôle dès qu’il existe. La matrice historique reste disponible pour le
retour arrière. Toute mutualisation ultérieure demande une validation métier.

## Préparer une répétition

1. Travailler sur une copie isolée et sauvegardée. Vérifier la base sélectionnée,
   la restauration de la sauvegarde et la disponibilité de la version qui lit les
   deux modèles de droits. Suspendre les écritures pendant la bascule et les contrôles.
2. Choisir une application A, un acteur affecté à A et un utilisateur sans
   affectation relevant du type par défaut. Relever pour chacun les droits de
   `GET /applications/{applicationId}/my-perms` et les actions disponibles. Garder
   aussi une application B sans affectation pour contrôler la portée des droits.
3. Depuis `backend/`, utiliser la même base pour Prisma et pour `psql`. Si l’URL
   Prisma contient des options propres à Prisma, employer une URL PostgreSQL
   compatible pour `psql`. Conserver les rapports avec la sauvegarde, hors du dépôt.

```sh
set -e
psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 -c 'SELECT current_database(), current_schema()'
psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/check-actor-roles.sql > avant-roles.txt
```

Le rapport fonctionne aussi avant la création de la colonne `roleTypeId`.
Il donne les nombres de types, de types rattachés, de types par défaut et
d’affectations, puis les types sans rôle. Relever les rattachements existants.

## Appliquer et comparer

```sh
set -e
pnpm db:deploy
psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/check-actor-roles.sql > apres-roles.txt
psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/audit-actor-role-migration.sql > audit-roles.txt
```

- Les nombres de types, de types par défaut et d’affectations restent identiques.
  Tous les types sont rattachés. La liste des types sans rôle est vide.
- L’audit doit retourner **zéro ligne**. Chaque ligne éventuelle identifie le type
  et le rôle à examiner. Une exécution SQL réussie peut donc signaler un écart.
- Rejouer les deux parcours avec les mêmes comptes et comparer les droits sur
  A et B. Vérifier les rattachements préexistants. En cas d’écart, garder les
  écritures suspendues et examiner les rapports avant toute décision.

## Revenir aux matrices historiques

Répéter ce retour sur la copie **avant toute modification ou mutualisation**
des rôles. Le script verrouille les tables, refait les contrôles dans une
transaction et détache uniquement les rôles créés par la reprise.

```sh
set -e
psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/rollback-actor-roles.sql
psql -X "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/check-actor-roles.sql > retour-roles.txt
diff -u avant-roles.txt retour-roles.txt
```

Le rapport initial et les accès des deux comptes doivent être retrouvés.
Comparer aussi les affectations et les matrices à la sauvegarde. Les lignes de
`ActorRoleMigrationBackup` portent alors une date `rolledBackAt`. Un second
passage du script ne doit modifier aucune ligne.

Le retour est refusé si un rôle a été supprimé, partagé, réaffecté ou modifié
(code, libellé, description, statut système, dates ou droits), si la matrice
historique a changé ou si le type ne concorde plus avec son rôle. Sur une
seconde copie, renommer un rôle repris et vérifier que l’audit le signale, que
le script échoue et que le nouveau nom et les rattachements sont préservés.
En cas de refus, examiner les écarts et préparer une restauration selon la
procédure de l’environnement. Ne pas forcer le script.

Le schéma et l’historique Prisma restent en place. `pnpm db:deploy` ne rejoue
donc pas la reprise. Pour une nouvelle répétition, repartir de la sauvegarde
initiale sur une autre copie. Sur une base conservée, prévoir une migration
dédiée après validation. Conserver l’historique Prisma et les sauvegardes techniques.

Les [tests PostgreSQL](../backend/tests/actor-role-migration.spec.ts) vérifient
également le type sans matrice, le rôle préexistant, la collision d’identifiants et
le refus transactionnel. Voir la [recette des treize parcours](./recette-habilitations.md).
