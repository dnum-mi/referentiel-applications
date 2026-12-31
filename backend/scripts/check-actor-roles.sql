-- Rapport en lecture seule, y compris avant l'ajout de la colonne roleTypeId.
-- Dans l'ancien schéma, la clé absente de la ligne JSON donne NULL.
SELECT count(*) AS actor_types, count(to_jsonb(a) ->> 'roleTypeId') AS linked_actor_types,
       count(*) FILTER (WHERE "isDefault") AS default_actor_types FROM "ActorType" a;
SELECT count(*) AS actor_assignments FROM "Actor";
-- La liste doit être vide immédiatement après la reprise.
SELECT a.id, a.label, to_jsonb(a) ->> 'roleTypeId' AS "roleTypeId"
FROM "ActorType" a WHERE to_jsonb(a) ->> 'roleTypeId' IS NULL ORDER BY a.id;
