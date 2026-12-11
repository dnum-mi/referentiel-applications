-- Contrôle après migration, par rapport à la sauvegarde originale.
SELECT c."actorTypeId", c."roleTypeId" FROM "ActorRoleMigrationBackup" c
LEFT JOIN "ActorType" a ON a.id = c."actorTypeId"
LEFT JOIN "RolePermissions" r ON r."roleTypeId" = c."roleTypeId"
LEFT JOIN "AppPermissions" p ON p."actorTypeId" = c."actorTypeId"
WHERE c."rolledBackAt" IS NULL AND (
 a.id IS NULL OR a."roleTypeId" IS DISTINCT FROM c."roleTypeId" OR
 r."roleTypeId" IS NULL OR (to_jsonb(r) - 'roleTypeId') IS DISTINCT FROM c.permissions OR
 (p."actorTypeId" IS NOT NULL) IS DISTINCT FROM c."hadPermissions" OR
 (c."hadPermissions" AND (to_jsonb(p) - 'actorTypeId') IS DISTINCT FROM c.permissions)
);
