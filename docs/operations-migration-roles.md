# Reprise des habilitations par rôle — #3484

La migration `20261211094500_migrate_actor_roles` crée un rôle transitoire par
type d'acteur non encore rattaché. Elle copie toutes les valeurs booléennes sans
les normaliser, y compris les permissions historiques désormais ignorées par le
moteur. Un type sans matrice reçoit une matrice entièrement fausse. Le type par
défaut reçoit un rôle système, protégé de la suppression. Les rôles déjà associés
et les affectations d'acteurs restent inchangés.

Déployer d'abord le moteur d'héritage #3482. Cette migration ne doit pas être
appliquée avec une ancienne version qui ne lit que les matrices des types.
Exécuter la répétition sur une copie de qualification et conserver une sauvegarde
avant la bascule. Aucune mutualisation de rôles n'est effectuée : elle nécessite
une validation métier des matrices cibles.

## Contrôle et application

Avec les outils PostgreSQL et la connexion de l'environnement sélectionné :

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/check-actor-roles.sql > avant-roles.txt
pnpm db:deploy
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/check-actor-roles.sql > apres-roles.txt
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/audit-actor-role-migration.sql > audit-roles.txt
```

Les deux premières requêtes donnent les nombres de types, de rattachements, de
types par défaut et d'affectations. La liste des types non rattachés et le rapport d’audit doivent être vides après
migration. Ils signalent les types non rattachés et les écarts par rapport aux valeurs
sauvegardées avant la migration. La sauvegarde technique `ActorRoleMigrationBackup` conserve en outre les
valeurs originales et les identifiants pour détecter les changements ultérieurs.
Conserver les rapports avec la sauvegarde. Vérifier également l'accès d'un acteur sur son application et celui
d'un utilisateur relevant du type par défaut.

## Retour arrière avant mutualisation

En maintenance, exécuter `scripts/rollback-actor-roles.sql` avec
`psql -v ON_ERROR_STOP=1`, puis relancer le rapport et les deux parcours. Le script
est transactionnel. Il détache uniquement les rôles créés par cette migration et
supprime leurs copies ; les matrices historiques conservées reprennent effet.
Il refuse le retour arrière si un rôle a été réaffecté, partagé, supprimé ou si
ses permissions ont changé, pour éviter de perdre une évolution postérieure.
Dans ce cas, examiner les écarts et restaurer la sauvegarde selon la procédure
de l'environnement, sans forcer le script.

Le schéma et l'entrée Prisma de migration restent présents après ce retour aux
matrices historiques. La prochaine exécution de `db:deploy` ne rejoue donc pas la
reprise. Un nouvel essai nécessite une migration de reprise dédiée, après correction
et validation ; ne pas effacer l'historique Prisma ni les sauvegardes techniques.

## Vérification automatisée

`actor-role-migration.spec.ts` utilise des tables temporaires PostgreSQL isolées
copiées du schéma réel : matrices différentes, type par défaut, type sans matrice,
rôle déjà rattaché, conservation d'affectation, rapport vide, aller-retour exact,
refus après changement et annulation sur collision. Les essais ne touchent aucune
base de production.
