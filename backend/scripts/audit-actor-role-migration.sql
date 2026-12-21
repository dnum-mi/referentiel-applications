-- Contrôle après migration, par rapport à la sauvegarde originale.
SELECT c."actorTypeId", c."roleTypeId" FROM "ActorRoleMigrationBackup" c
LEFT JOIN "ActorType" a ON a.id = c."actorTypeId"
LEFT JOIN "RoleType" t ON t.id = c."roleTypeId"
LEFT JOIN "RolePermissions" r ON r."roleTypeId" = c."roleTypeId"
LEFT JOIN "AppPermissions" p ON p."actorTypeId" = c."actorTypeId"
WHERE c."rolledBackAt" IS NULL AND (
 a.id IS NULL OR a."roleTypeId" IS DISTINCT FROM c."roleTypeId" OR
 t.id IS NULL OR t.code IS DISTINCT FROM 'LEGACY_' || md5(c."actorTypeId") OR
 t."createdAt" IS DISTINCT FROM c."createdAt" OR t."updatedAt" IS DISTINCT FROM c."createdAt" OR
 t.label IS DISTINCT FROM a.label OR t.description IS DISTINCT FROM a.description OR
 t."isSystem" IS DISTINCT FROM a."isDefault" OR
 EXISTS (SELECT 1 FROM "ActorType" other
         WHERE other."roleTypeId" = c."roleTypeId" AND other.id <> c."actorTypeId") OR
 r."roleTypeId" IS NULL OR (to_jsonb(r) - 'roleTypeId') IS DISTINCT FROM c.permissions OR
 (p."actorTypeId" IS NOT NULL) IS DISTINCT FROM c."hadPermissions" OR
 (c."hadPermissions" AND (to_jsonb(p) - 'actorTypeId') IS DISTINCT FROM c.permissions)
);
