-- #3484: reprise iso-droits. Aucun regroupement ni suppression de matrice historique.
BEGIN;
CREATE TABLE "ActorRoleMigrationBackup" (
  "actorTypeId" TEXT NOT NULL PRIMARY KEY,
  "roleTypeId" TEXT NOT NULL UNIQUE,
  "permissions" JSONB NOT NULL,
  "hadPermissions" BOOLEAN NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "rolledBackAt" TIMESTAMP(3)
);
LOCK TABLE "ActorType", "AppPermissions", "RoleType", "RolePermissions" IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE role_migration_candidates ON COMMIT DROP AS
SELECT id, label, description, "isDefault", ('legacy-3484-' || id) AS "newRoleId"
FROM "ActorType" WHERE "roleTypeId" IS NULL;

INSERT INTO "ActorRoleMigrationBackup" ("actorTypeId", "roleTypeId", permissions, "hadPermissions")
SELECT c.id, c."newRoleId", jsonb_build_object('AppRead', COALESCE(p."AppRead", false), 'AppWrite', COALESCE(p."AppWrite", false), 'AppWritePriority', COALESCE(p."AppWritePriority", false), 'ActorRead', COALESCE(p."ActorRead", false), 'ActorWrite', COALESCE(p."ActorWrite", false), 'ComplianceRead', COALESCE(p."ComplianceRead", false), 'ComplianceWrite', COALESCE(p."ComplianceWrite", false), 'HostingRead', COALESCE(p."HostingRead", false), 'HostingWrite', COALESCE(p."HostingWrite", false), 'MetadataRead', COALESCE(p."MetadataRead", false), 'DataRead', COALESCE(p."DataRead", false), 'DataWrite', COALESCE(p."DataWrite", false), 'TechnologyRead', COALESCE(p."TechnologyRead", false), 'TechnologyWrite', COALESCE(p."TechnologyWrite", false), 'RelationRead', COALESCE(p."RelationRead", false), 'RelationWrite', COALESCE(p."RelationWrite", false), 'LinkRead', COALESCE(p."LinkRead", false), 'LinkWrite', COALESCE(p."LinkWrite", false), 'ReportRead', COALESCE(p."ReportRead", false), 'ReportPost', COALESCE(p."ReportPost", false), 'ReportManage', COALESCE(p."ReportManage", false)), p."actorTypeId" IS NOT NULL
FROM role_migration_candidates c LEFT JOIN "AppPermissions" p ON p."actorTypeId" = c.id;

-- Les identifiants réservés rendent la reprise traçable et le retour arrière borné.
-- Une collision fait échouer la transaction sans rattachement partiel.
INSERT INTO "RoleType" (id, code, label, description, "isSystem", "updatedAt")
SELECT "newRoleId", 'LEGACY_' || md5(id), label, description, "isDefault", CURRENT_TIMESTAMP
FROM role_migration_candidates;
INSERT INTO "RolePermissions" ("roleTypeId", "AppRead", "AppWrite", "AppWritePriority", "ActorRead", "ActorWrite", "ComplianceRead", "ComplianceWrite", "HostingRead", "HostingWrite", "MetadataRead", "DataRead", "DataWrite", "TechnologyRead", "TechnologyWrite", "RelationRead", "RelationWrite", "LinkRead", "LinkWrite", "ReportRead", "ReportPost", "ReportManage")
SELECT c."newRoleId", COALESCE(p."AppRead", false), COALESCE(p."AppWrite", false), COALESCE(p."AppWritePriority", false), COALESCE(p."ActorRead", false), COALESCE(p."ActorWrite", false), COALESCE(p."ComplianceRead", false), COALESCE(p."ComplianceWrite", false), COALESCE(p."HostingRead", false), COALESCE(p."HostingWrite", false), COALESCE(p."MetadataRead", false), COALESCE(p."DataRead", false), COALESCE(p."DataWrite", false), COALESCE(p."TechnologyRead", false), COALESCE(p."TechnologyWrite", false), COALESCE(p."RelationRead", false), COALESCE(p."RelationWrite", false), COALESCE(p."LinkRead", false), COALESCE(p."LinkWrite", false), COALESCE(p."ReportRead", false), COALESCE(p."ReportPost", false), COALESCE(p."ReportManage", false)
FROM role_migration_candidates c LEFT JOIN "AppPermissions" p ON p."actorTypeId" = c.id;
UPDATE "ActorType" a SET "roleTypeId" = c."newRoleId"
FROM role_migration_candidates c WHERE a.id = c.id;
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM role_migration_candidates c
    JOIN "RolePermissions" r ON r."roleTypeId" = c."newRoleId"
    LEFT JOIN "AppPermissions" p ON p."actorTypeId" = c.id
    WHERE r."AppRead" IS DISTINCT FROM COALESCE(p."AppRead", false) OR
      r."AppWrite" IS DISTINCT FROM COALESCE(p."AppWrite", false) OR
      r."AppWritePriority" IS DISTINCT FROM COALESCE(p."AppWritePriority", false) OR
      r."ActorRead" IS DISTINCT FROM COALESCE(p."ActorRead", false) OR
      r."ActorWrite" IS DISTINCT FROM COALESCE(p."ActorWrite", false) OR
      r."ComplianceRead" IS DISTINCT FROM COALESCE(p."ComplianceRead", false) OR
      r."ComplianceWrite" IS DISTINCT FROM COALESCE(p."ComplianceWrite", false) OR
      r."HostingRead" IS DISTINCT FROM COALESCE(p."HostingRead", false) OR
      r."HostingWrite" IS DISTINCT FROM COALESCE(p."HostingWrite", false) OR
      r."MetadataRead" IS DISTINCT FROM COALESCE(p."MetadataRead", false) OR
      r."DataRead" IS DISTINCT FROM COALESCE(p."DataRead", false) OR
      r."DataWrite" IS DISTINCT FROM COALESCE(p."DataWrite", false) OR
      r."TechnologyRead" IS DISTINCT FROM COALESCE(p."TechnologyRead", false) OR
      r."TechnologyWrite" IS DISTINCT FROM COALESCE(p."TechnologyWrite", false) OR
      r."RelationRead" IS DISTINCT FROM COALESCE(p."RelationRead", false) OR
      r."RelationWrite" IS DISTINCT FROM COALESCE(p."RelationWrite", false) OR
      r."LinkRead" IS DISTINCT FROM COALESCE(p."LinkRead", false) OR
      r."LinkWrite" IS DISTINCT FROM COALESCE(p."LinkWrite", false) OR
      r."ReportRead" IS DISTINCT FROM COALESCE(p."ReportRead", false) OR
      r."ReportPost" IS DISTINCT FROM COALESCE(p."ReportPost", false) OR
      r."ReportManage" IS DISTINCT FROM COALESCE(p."ReportManage", false)
  ) THEN RAISE EXCEPTION 'Role migration permission mismatch'; END IF;
END $$;
COMMIT;
