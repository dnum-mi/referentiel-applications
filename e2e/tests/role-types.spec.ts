import { randomUUID } from "node:crypto";
import { test as base, expect } from "@playwright/test";
import { AdminPage, loginAs } from "../pom";
import { dbQuery } from "../support/db";

base.describe("Types de rôles fonctionnels (#3474, #3475, #3478)", () => {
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
        const admin = new AdminPage(page);
        await admin.open();
        await admin.openPermsMatrixTab();
        const firstCompliance = page
          .getByTestId(`app-perms-row-${actorTypeAId}`)
          .getByTestId("inherited-Compliance");
        await expect(firstCompliance).toHaveText("RW");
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
        await admin.expectRoleTypeSummaryRow({
          code: sharedCode,
          label: "E2E Sécurité des SI",
          description: "Habilitations partagées RSI et ALS",
          actorTypesCount: 2,
        });

        // Consultation du détail et des permissions du rôle partagé
        const detailModal = await admin.openRoleTypeDetail(sharedCode);
        await expect(
          detailModal.getByTestId("role-type-detail-code"),
        ).toContainText(sharedCode);
        await expect(
          detailModal.getByTestId("role-type-detail-actor-types"),
        ).toContainText("E2E Animateur Local Sécurité");
        await expect(
          detailModal.getByTestId("role-type-detail-actor-types"),
        ).toContainText("E2E Responsable SSI");
        await expect(detailModal.getByTestId("role-perm-value-App")).toHaveText(
          "Lecture seule",
        );
        await expect(
          detailModal.getByTestId("role-perm-value-Compliance"),
        ).toHaveText("Lecture et écriture");
        await expect(
          detailModal.getByTestId("role-perm-value-Hosting"),
        ).toHaveText("Aucun droit");

        await admin.editRoleTypeDetail(
          { label: "E2E Annulation", description: "Sans effet" },
          true,
        );
        await expect(
          detailModal.getByTestId("role-type-detail-label"),
        ).toHaveText("E2E Sécurité des SI");
        await admin.editRoleTypeDetail({
          label: "E2E Rôle renommé",
          description: "E2E Description modifiée",
        });
        await expect(
          detailModal.getByTestId("role-type-detail-code"),
        ).toContainText(sharedCode);
        await expect(
          detailModal.getByTestId("role-perm-value-Compliance"),
        ).toHaveText("Lecture et écriture");
        await expect(
          detailModal.getByTestId("role-type-detail-actor-types"),
        ).toContainText("E2E Responsable SSI");
        await dbQuery(
          `INSERT INTO "ActorType" (id, label, "roleTypeId")
           SELECT $1, $2, id FROM "RoleType" WHERE code = $3`,
          [actorTypeCId, "E2E Type témoin", freeCode],
        );
        await detailModal.getByTestId("role-edit").click();
        const compliance = detailModal.getByTestId(
          "role-perm-value-Compliance",
        );
        // De lecture/écriture à lecture seule.
        await compliance.getByRole("button").click();
        await compliance.getByRole("button").click();
        await detailModal.getByTestId("role-preview").click();
        await expect(compliance).toContainText(
          "Lecture et écriture → Lecture seule",
        );
        const impact = detailModal.getByTestId("role-permission-impact");
        await expect(impact).toContainText("E2E Responsable SSI");
        await expect(impact).toContainText("E2E Animateur Local Sécurité");
        await expect(impact).not.toContainText("E2E Type témoin");
        await detailModal.getByTestId("role-confirm").click();
        await expect(compliance).toHaveText("Lecture seule");

        await page.keyboard.press("Escape");
        await expect(detailModal).toBeHidden();
        await admin.openPermsMatrixTab();
        await expect(firstCompliance).toHaveText("RO");
        await page.getByTestId("app-perms-history-btn").click();
        const audit = page
          .getByTestId("app-perms-matrix-history-table")
          .getByRole("row")
          .filter({ hasText: sharedCode })
          .filter({ hasText: "Modification des droits du rôle" });
        await expect(audit).toContainText("Conformités - Écriture : Oui → Non");
        await page.reload();
        await admin.openPermsMatrixTab();
        for (const [id, value] of [
          [actorTypeAId, "RO"],
          [actorTypeBId, "RO"],
          [actorTypeCId, "-"],
        ]) {
          const row = page.getByTestId(`app-perms-row-${id}`);
          await expect(row.getByRole("rowheader")).toContainText(
            "Droits hérités du rôle",
          );
          await expect(row.getByTestId("inherited-Compliance")).toHaveText(
            value,
          );
        }
        await dbQuery('DELETE FROM "ActorType" WHERE id = $1', [actorTypeCId]);
        await admin.openRoleTypesTab();
        await admin.expectRoleTypeDeletionBlocked(sharedCode, [
          "E2E Animateur Local Sécurité",
          "E2E Responsable SSI",
        ]);
        await admin.deleteRoleType(freeCode);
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
