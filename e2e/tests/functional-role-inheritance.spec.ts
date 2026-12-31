import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { ApiClient } from "../fixtures/api-client";
import { ApplicationPage, loginAs } from "../pom";
import { dbQuery } from "../support/db";

test("limite les écritures à la fiche concernée et retire les droits d’une seule affectation (#3482, #3483)", async ({
  page,
}) => {
  const [a, b] = [randomUUID(), randomUUID()];
  const types = [randomUUID(), randomUUID()];
  const roles = [randomUUID(), randomUUID()];
  const rssi = randomUUID();
  const tech = randomUUID();
  try {
    for (const [index, app] of [a, b].entries()) {
      await dbQuery(
        `INSERT INTO "Application" (id,label,description) VALUES ($1,$2,'Recette habilitations')`,
        [app, `E2E Droits ${app}`],
      );
      await dbQuery(
        `INSERT INTO "Compliance" (id,"applicationId",homologation_status) VALUES ($1,$2,'en_cours')`,
        [randomUUID(), app],
      );
      await dbQuery(
        `INSERT INTO "RoleType" (id,code,label,"updatedAt") VALUES ($1::text,$1::text,$2,NOW())`,
        [roles[index], index === 0 ? "E2E RSSI" : "E2E Technologies"],
      );
      await dbQuery(
        `INSERT INTO "RolePermissions" ("roleTypeId","ComplianceRead","ComplianceWrite","TechnologyRead","TechnologyWrite") VALUES ($1,true,$2,true,$3)`,
        [roles[index], index === 0, index === 1],
      );
      await dbQuery(
        `INSERT INTO "ActorType" (id,label,"roleTypeId") VALUES ($1,$2,$3)`,
        [types[index], `E2E Fonction ${index}`, roles[index]],
      );
    }
    const assign = (id: string, type: string) =>
      dbQuery(
        `INSERT INTO "Actor" (id, "applicationId", "actorTypeId",email) VALUES ($1,$2,$3,'user@example.com')`,
        [id, a, type],
      );
    await assign(rssi, types[0]);
    await loginAs(page, "user");
    const api = await ApiClient.fromPage(page);
    const fiche = new ApplicationPage(page);
    await test.step("#3482 — enregistrer sur A et contrôler le refus sur B", async () => {
      await fiche.open(a, "tab-compliances");
      await fiche.setHomologationStatus("Non réalisée");
      expect((await api.compliance(a))?.homologation_status).toBe(
        "non_realisee",
      );
      await fiche.open(b, "tab-compliances");
      await fiche.expectHomologationReadOnly();
      expect(
        await api.complianceUpdateStatus(b, {
          homologation_status: "non_realisee",
        }),
      ).toBe(403);
      expect((await api.compliance(b))?.homologation_status).toBe("en_cours");
    });
    await test.step("#3483 — cumuler puis retirer uniquement l’écriture sur les technologies", async () => {
      await assign(tech, types[1]);
      await fiche.open(a, "tab-technologies");
      await fiche.expectTechnologyCreationAllowed(true);
      const before = await api.myPerms(a);
      expect(before?.filter((p) => p === "ComplianceRead")).toHaveLength(1);
      expect(before).toContain("TechnologyWrite");
      await dbQuery('DELETE FROM "Actor" WHERE id=$1', [tech]);
      await page.reload();
      await fiche.expectTechnologyCreationAllowed(false);
      const after = await api.myPerms(a);
      expect(after).toEqual(
        expect.arrayContaining(["ComplianceRead", "ComplianceWrite"]),
      );
      expect(after).not.toContain("TechnologyWrite");
      await fiche.openTab("tab-compliances");
      await fiche.expectHomologationPreview(/Non réalisée/i);
    });
  } finally {
    await dbQuery('DELETE FROM "Application" WHERE id = ANY($1)', [[a, b]]);
    await dbQuery('DELETE FROM "ActorType" WHERE id = ANY($1)', [types]);
    await dbQuery('DELETE FROM "RoleType" WHERE id = ANY($1)', [roles]);
  }
});
