import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { loginAs } from "../pom";
import { FunctionalRolesPage } from "../pom/functional-roles.page";
import { dbQuery } from "../support/db";

test("prévisualise, annule puis confirme le remplacement des droits sur deux applications (#3480)", async ({
  page,
}) => {
  const type = randomUUID();
  const compliance = randomUUID();
  const technology = randomUUID();
  const applications = [randomUUID(), randomUUID()];
  const role = () =>
    dbQuery('SELECT "roleTypeId" FROM "ActorType" WHERE id=$1', [type]);
  try {
    await dbQuery(
      `INSERT INTO "RoleType" (id, code, label, "updatedAt") VALUES ($1::text,$1::text,'Conformité',NOW()), ($2::text,$2::text,'Technologies',NOW())`,
      [compliance, technology],
    );
    await dbQuery(
      `INSERT INTO "RolePermissions" ("roleTypeId","ComplianceRead","ComplianceWrite","TechnologyRead","TechnologyWrite") VALUES ($1,true,true,true,false),($2,true,false,true,true)`,
      [compliance, technology],
    );
    await dbQuery(
      `INSERT INTO "ActorType" (id,label,"roleTypeId") VALUES ($1,'E2E Architecte technique',$2)`,
      [type, compliance],
    );
    for (const [index, id] of applications.entries()) {
      await dbQuery(
        `INSERT INTO "Application" (id,label,description) VALUES ($1,$2,'Recette #3480')`,
        [id, `E2E Architecture ${index + 1}`],
      );
      await dbQuery(
        `INSERT INTO "Actor" (id,"applicationId","actorTypeId") VALUES ($1,$2,$3)`,
        [randomUUID(), id, type],
      );
    }
    await loginAs(page, "admin");
    const admin = new FunctionalRolesPage(page);
    await admin.open();
    await admin.openPermsMatrixTab();
    const preview = {
      change:
        /Droits gagnés\s*Technologie - Écriture\s*Droits perdus\s*Conformités - Écriture\s*Affectations concernées/,
      assignments: [
        "E2E Architecture 1 — 1 affectation",
        "E2E Architecture 2 — 1 affectation",
      ],
    };
    await admin.reassignRole(type, technology, { ...preview, cancel: true });
    expect(await role()).toEqual([{ roleTypeId: compliance }]);
    await admin.expectMatrixRight(type, "Compliance", "RW");
    await admin.reassignRole(type, technology, { ...preview, cancel: false });
    await admin.expectMatrixRight(type, "Compliance", "RO");
    await admin.expectMatrixRight(type, "Technology", "RW");
    expect(await role()).toEqual([{ roleTypeId: technology }]);
    await admin.openPermissionHistory();
    await admin.expectPermissionEvent(
      type,
      "Rattachement du type d’acteur",
      "Conformité → Technologies",
      { object: "E2E Architecte technique" },
    );
  } finally {
    await dbQuery('DELETE FROM "Application" WHERE id = ANY($1)', [
      applications,
    ]);
    await dbQuery('DELETE FROM "Metadata" WHERE description LIKE $1', [
      `%(${type})%`,
    ]);
    await dbQuery('DELETE FROM "ActorType" WHERE id=$1', [type]);
    await dbQuery('DELETE FROM "RoleType" WHERE id = ANY($1)', [
      [compliance, technology],
    ]);
  }
});
