import { randomUUID } from "node:crypto";
import { test } from "@playwright/test";
import { loginAs } from "../pom";
import { FunctionalRolesPage } from "../pom/functional-roles.page";
import { dbQuery } from "../support/db";

test("retrouve les changements de droits dans le journal puis vérifie leurs sources par application (#3485, #3486)", async ({
  page,
}) => {
  const account = randomUUID();
  const email = `e2e-diagnostic-${account}@example.test`;
  const previous = randomUUID();
  const role = randomUUID();
  const type = randomUUID();
  const [a, b] = [randomUUID(), randomUUID()];
  const label = (id: string) => `E2E Diagnostic ${id.slice(0, 8)}`;
  try {
    // Permission individuelle historique, non délégable dans le formulaire actuel.
    await dbQuery(
      `INSERT INTO "User" (id, email, "additionalPermissions", "emailNotificationsEnabled")
       VALUES ($1, $2, '{ComplianceWrite}', false)`,
      [account, email],
    );
    await dbQuery(
      `INSERT INTO "RoleType" (id, code, label, "updatedAt")
       VALUES ($1::text, $1::text, 'E2E Initial', NOW()), ($2::text, $2::text, 'E2E Conformité', NOW())`,
      [previous, role],
    );
    await dbQuery(
      `INSERT INTO "RolePermissions" ("roleTypeId", "ComplianceRead") VALUES ($1, false), ($2, true)`,
      [previous, role],
    );
    await dbQuery(
      `INSERT INTO "ActorType" (id, label, "roleTypeId") VALUES ($1, 'E2E Auditeur', $2)`,
      [type, previous],
    );
    // Le diagnostic doit aussi retrouver une application sans indice de qualité.
    await dbQuery(
      `INSERT INTO "Application" (id, label, description, quality) VALUES ($1, $2, 'Recette A', 80), ($3, $4, 'Recette B', NULL)`,
      [a, label(a), b, label(b)],
    );
    await dbQuery(
      `INSERT INTO "Actor" (id, "applicationId", "actorTypeId", email) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), a, type, email],
    );
    await loginAs(page, "admin");
    const admin = new FunctionalRolesPage(page);
    await admin.open();

    await test.step("#3485 — modifier le droit, réaffecter le type et relire les deux événements", async () => {
      await admin.openRoleTypesTab();
      await admin.openRoleTypeDetail(role);
      await admin.setComplianceWrite(true);
      await admin.openPermsMatrixTab();
      await admin.reassignRole(type, role);
      await admin.openPermissionHistory();
      for (const [id, operation, object, change] of [
        [
          role,
          "Modification des droits du rôle",
          "E2E Conformité",
          "Conformités - Écriture : Non → Oui",
        ],
        [
          type,
          "Rattachement du type d’acteur",
          "E2E Auditeur",
          "Libellé du rôle : E2E Initial → E2E Conformité",
        ],
      ]) {
        const [event] = await dbQuery<{ date: string }>(
          `SELECT to_char("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY HH24:MI') AS date
           FROM "Metadata" WHERE "permissionAudit" #>> '{objects,0,id}' = $1`,
          [id],
        );
        await admin.expectPermissionEvent(id, operation, change, {
          object,
          author: "admin@example.com",
          date: event.date,
        });
      }
      await admin.closePermissionHistory();
    });

    await test.step("#3486 — isoler les sources applicatives en lecture seule", async () => {
      await admin.openDiagnostic(email);
      await admin.expectComplianceSources(email, label(a), {
        inherited: `E2E Auditeur — rôle E2E Conformité (${role})`,
      });
      await admin.expectComplianceSources(email, label(b), { absent: role });
    });
  } finally {
    await dbQuery(
      'DELETE FROM "Metadata" WHERE "permissionAudit" #>> \'{objects,0,id}\' = ANY($1)',
      [[role, type]],
    );
    await dbQuery('DELETE FROM "Application" WHERE id = ANY($1)', [[a, b]]);
    await dbQuery('DELETE FROM "ActorType" WHERE id = $1', [type]);
    await dbQuery('DELETE FROM "RoleType" WHERE id = ANY($1)', [
      [previous, role],
    ]);
    await dbQuery('DELETE FROM "User" WHERE id = $1', [account]);
  }
});
