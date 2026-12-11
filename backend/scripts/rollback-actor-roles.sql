-- #3484: à exécuter en maintenance sur une copie sauvegardée, avant mutualisation.
-- Conserve le schéma et l'historique Prisma ; n'efface que les rôles de cette reprise.
BEGIN;
LOCK TABLE "ActorType", "AppPermissions", "RoleType", "RolePermissions", "ActorRoleMigrationBackup" IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE role_migration_rollback ON COMMIT DROP AS
SELECT "roleTypeId" AS id, "actorTypeId", permissions, "hadPermissions"
FROM "ActorRoleMigrationBackup" WHERE "rolledBackAt" IS NULL;
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM role_migration_rollback c
    LEFT JOIN "ActorType" a ON a.id = c."actorTypeId"
    LEFT JOIN "RolePermissions" r ON r."roleTypeId" = c.id
    LEFT JOIN "AppPermissions" p ON p."actorTypeId" = c."actorTypeId"
    WHERE a.id IS NULL OR a."roleTypeId" IS DISTINCT FROM c.id OR r."roleTypeId" IS NULL OR
      (to_jsonb(r) - 'roleTypeId') IS DISTINCT FROM c.permissions OR
      (p."actorTypeId" IS NOT NULL) IS DISTINCT FROM c."hadPermissions" OR
      (c."hadPermissions" AND (to_jsonb(p) - 'actorTypeId') IS DISTINCT FROM c.permissions)
  ) OR EXISTS (
    SELECT 1 FROM "ActorType" a JOIN role_migration_rollback c ON a."roleTypeId" = c.id
    WHERE a.id <> c."actorTypeId"
  ) THEN RAISE EXCEPTION 'Rollback refused: roles changed or shared since migration'; END IF;
END $$;
UPDATE "ActorType" a SET "roleTypeId" = NULL
FROM role_migration_rollback c WHERE a.id = c."actorTypeId";
DELETE FROM "RoleType" r USING role_migration_rollback c WHERE r.id = c.id;
UPDATE "ActorRoleMigrationBackup" SET "rolledBackAt" = CURRENT_TIMESTAMP WHERE "rolledBackAt" IS NULL;
COMMIT;
