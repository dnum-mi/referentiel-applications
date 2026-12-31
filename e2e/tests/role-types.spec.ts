import { randomUUID } from "node:crypto";
import { test as base } from "@playwright/test";
import { loginAs } from "../pom";
import { FunctionalRolesPage } from "../pom/functional-roles.page";
import { dbQuery } from "../support/db";

base.describe("Types de rôles fonctionnels (#3474 à #3478)", () => {
  base(
    "crée un rôle libre, modifie un rôle partagé et relit les droits des trois types d’acteurs",
    async ({ page }) => {
      const suffix = Date.now();
      const freeCode = `E2E_FREE_${suffix}`;
      const sharedCode = `E2E_SSI_${suffix}`;
      const sharedId = randomUUID();
      const actorTypeAId = randomUUID();
      const actorTypeBId = randomUUID();
      const actorTypeCId = randomUUID();

      await dbQuery(
        `INSERT INTO "RoleType" ("id", "code", "label", "description", "isSystem", "updatedAt")
         VALUES ($1, $2, $3, $4, false, NOW())`,
        [
          sharedId,
          sharedCode,
          "E2E Sécurité des SI",
          "Habilitations partagées RSI et ALS",
        ],
      );
      await dbQuery(
        `INSERT INTO "RolePermissions" ("roleTypeId", "AppRead", "ComplianceRead", "ComplianceWrite", "MetadataRead")
         VALUES ($1, true, true, true, true)`,
        [sharedId],
      );
      await dbQuery(
        `INSERT INTO "ActorType" ("id", "code", "label", "isDefault", "roleTypeId")
         VALUES ($1, $2, $3, false, $4), ($5, $6, $7, false, $4)`,
        [
          actorTypeAId,
          `E2E_RSI_${suffix}`.slice(0, 45),
          "E2E Responsable SSI",
          sharedId,
          actorTypeBId,
          `E2E_ALS_${suffix}`.slice(0, 45),
          "E2E Animateur Local Sécurité",
        ],
      );

      try {
        await loginAs(page, "admin");
        const admin = new FunctionalRolesPage(page);
        await admin.open();
        await admin.openPermsMatrixTab();
        await admin.expectMatrixRight(actorTypeAId, "Compliance", "RW");
        await admin.openRoleTypesTab();

        // Création via l'UI d'un rôle libre (0 type d'acteur associé)
        await admin.createRoleTypeFromModal({
          code: freeCode,
          label: "E2E Rôle libre",
        });

        await admin.expectRoleTypeSummaryRow({
          code: freeCode,
          label: "E2E Rôle libre",
          description: "—",
          actorTypesCount: 0,
        });
        await admin.expectEmptyRole(freeCode);
        await admin.createRoleTypeFromModal(
          { code: freeCode, label: "E2E Doublon" },
          409,
        );
        const sharedRole = {
          code: sharedCode,
          label: "E2E Sécurité des SI",
          description: "Habilitations partagées RSI et ALS",
        };
        await admin.expectRoleTypeSummaryRow({
          ...sharedRole,
          actorTypesCount: 2,
        });

        // Consultation du détail et des permissions du rôle partagé
        const actors = ["E2E Animateur Local Sécurité", "E2E Responsable SSI"];
        const rights = {
          App: "Lecture seule",
          Compliance: "Lecture et écriture",
          Hosting: "Aucun droit",
        };
        await admin.openRoleTypeDetail(sharedCode, sharedRole);
        await admin.expectRoleDetails(sharedCode, actors, rights);
        await admin.editRoleTypeDetail(
          { label: "E2E Annulation", description: "Sans effet" },
          true,
        );
        await admin.expectRoleLabel(sharedRole.label);
        const renamed = {
          label: "E2E Rôle renommé",
          description: "E2E Description modifiée",
        };
        await admin.editRoleTypeDetail(renamed);
        await page.reload();
        await admin.expectSelectedTab("Types de rôles");
        await admin.expectRoleTypeSummaryRow({
          code: sharedCode,
          ...renamed,
          actorTypesCount: 2,
        });
        await admin.openRoleTypeDetail(sharedCode, renamed);
        await admin.expectRoleDetails(sharedCode, actors, rights);
        await dbQuery(
          `INSERT INTO "ActorType" (id, label, "roleTypeId")
           SELECT $1, $2, id FROM "RoleType" WHERE code = $3`,
          [actorTypeCId, "E2E Type témoin", freeCode],
        );
        await admin.setComplianceWrite(sharedId, false, {
          included: actors,
          excluded: "E2E Type témoin",
        });
        await admin.expectMatrixRight(actorTypeAId, "Compliance", "RO");
        await admin.openPermissionHistory();
        await admin.expectPermissionEvent(
          sharedCode,
          "Modification des droits du rôle",
          "Conformités - Écriture : Oui → Non",
        );
        await page.reload();
        await admin.expectSelectedTab("Matrice des permissions");
        for (const [id, value] of [
          [actorTypeAId, "RO"],
          [actorTypeBId, "RO"],
          [actorTypeCId, "-"],
        ]) {
          await admin.expectMatrixRight(id, "Compliance", value);
          const shared = id !== actorTypeCId;
          await admin.expectInheritedRights(
            id,
            shared
              ? { label: renamed.label, code: sharedCode }
              : { label: "E2E Rôle libre", code: freeCode },
            shared ? "Lecture seule" : "Aucun droit",
          );
        }
        await dbQuery('DELETE FROM "ActorType" WHERE id = $1', [actorTypeCId]);
        await admin.openRoleTypesTab();
        await admin.cancelRoleTypeDeletion(freeCode);
        await admin.openRoleTypeDeletion(freeCode);
        await admin.confirmRoleTypeDeletion(freeCode);
        await admin.expectRoleTypeDeletionBlocked(sharedCode, actors);
      } finally {
        await dbQuery(`DELETE FROM "ActorType" WHERE "id" IN ($1, $2, $3)`, [
          actorTypeAId,
          actorTypeBId,
          actorTypeCId,
        ]);
        await dbQuery(`DELETE FROM "RoleType" WHERE "code" IN ($1, $2)`, [
          freeCode,
          sharedCode,
        ]);
      }
    },
  );
});

base(
  "US-19 — gère le rôle depuis la liste et recontrôle les rattachements à la suppression (#3645)",
  async ({ page }) => {
    const [role, system, first, second] = Array.from({ length: 4 }, () =>
      randomUUID(),
    );
    const code = `E2E_ROLE_${role.slice(0, 8)}`;
    const systemCode = `E2E_SYS_${system.slice(0, 8)}`;
    const label = "E2E Pilotage renommé";
    const admin = new FunctionalRolesPage(page);
    const checkCount = (actorTypesCount: number) =>
      admin.expectRoleTypeSummaryRow({
        code,
        label,
        description: "—",
        actorTypesCount,
      });
    try {
      // Rôle système sans rattachement, impossible à créer depuis l’interface.
      await dbQuery(
        `INSERT INTO "RoleType" (id, code, label, "isSystem", "updatedAt")
       VALUES ($1, $2, 'E2E Pilotage', false, NOW()), ($3, $4, 'E2E Système', true, NOW())`,
        [role, code, system, systemCode],
      );
      await dbQuery(
        'INSERT INTO "RolePermissions" ("roleTypeId") VALUES ($1), ($2)',
        [role, system],
      );
      await dbQuery(
        `INSERT INTO "ActorType" (id, label, "roleTypeId")
       VALUES ($1, 'E2E Pilote', $3), ($2, 'E2E Adjoint', $3)`,
        [first, second, role],
      );
      await loginAs(page, "admin");
      await admin.open();
      await admin.openRoleTypesTab();
      await admin.expectRoleTypeDeletionBlocked(systemCode, "system");
      await admin.renameRoleFromRow(code, label);
      await checkCount(2);
      await admin.openRolePermissionsFromRow(code, role);
      await admin.openRoleTypesTab();
      await admin.expectRoleTypeDeletionBlocked(code, [
        "E2E Pilote",
        "E2E Adjoint",
      ]);
      await admin.reassignRole(first, system);
      await admin.openRoleTypesTab();
      await checkCount(1);
      await admin.expectRoleTypeDeletionBlocked(code, ["E2E Adjoint"]);
      await admin.reassignRole(second, system);
      await admin.openRoleTypesTab();
      await checkCount(0);

      // Un autre administrateur rattache un type après l'ouverture de la confirmation.
      await admin.openRoleTypeDeletion(code);
      await dbQuery('UPDATE "ActorType" SET "roleTypeId"=$1 WHERE id=$2', [
        role,
        first,
      ]);
      await admin.confirmRoleTypeDeletion(code, "E2E Pilote");
      await checkCount(1);
      await admin.reassignRole(first, system);
      await admin.openRoleTypesTab();
      await admin.openRoleTypeDeletion(code);
      await admin.confirmRoleTypeDeletion(code);
      await admin.openPermsMatrixTab();
      await admin.expectRoleRemovedFromMatrix(role, system);
      await admin.openPermissionHistory();
      await admin.expectPermissionEvent(
        code,
        "Suppression du rôle",
        `Libellé : ${label} → —`,
      );
    } finally {
      await dbQuery(
        `DELETE FROM "Metadata" WHERE "permissionAudit" #>> '{objects,0,id}' = ANY($1)`,
        [[role, first, second]],
      );
      await dbQuery('DELETE FROM "ActorType" WHERE id IN ($1, $2)', [
        first,
        second,
      ]);
      await dbQuery('DELETE FROM "RoleType" WHERE id IN ($1, $2)', [
        role,
        system,
      ]);
    }
  },
);
