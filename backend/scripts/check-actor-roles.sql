-- Rapport en lecture seule : conserver la sortie avant/après la migration.
SELECT count(*) AS actor_types, count("roleTypeId") AS linked_actor_types,
       count(*) FILTER (WHERE "isDefault") AS default_actor_types FROM "ActorType";
SELECT count(*) AS actor_assignments FROM "Actor";
-- Les deux résultats suivants doivent être vides après la reprise.
SELECT a.id, a.label, a."roleTypeId" FROM "ActorType" a WHERE a."roleTypeId" IS NULL;
