import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { AdminPage, loginAs } from "../pom";
import { ActorTypeRoleForm } from "../pom/actor-type-role.form";
import { dbQuery } from "../support/db";

test("rattache un nouveau type d'acteur au rôle prévisualisé, sans matrice propre (#3479)", async ({
  page,
}) => {
  const id = randomUUID();
  const code = `E2E_ROLE_${Date.now()}`;
  const actorCode = `E2E_ACTOR_${Date.now()}`;
  await dbQuery(
    `INSERT INTO "RoleType" (id, code, label, "updatedAt") VALUES ($1, $2, 'E2E Sécurité', NOW())`,
    [id, code],
  );
  await dbQuery(
    `INSERT INTO "RolePermissions" ("roleTypeId", "ComplianceRead", "ComplianceWrite") VALUES ($1, true, true)`,
    [id],
  );
  try {
    await loginAs(page, "admin");
    const admin = new AdminPage(page);
    await admin.open();
    await admin.openPermsMatrixTab();
    const actorId = await new ActorTypeRoleForm(page).create({
      code: actorCode,
      label: "E2E Responsable SSI",
      roleTypeId: id,
      roleLabel: `E2E Sécurité (${code})`,
    });
    expect(
      await dbQuery(`SELECT "roleTypeId" FROM "ActorType" WHERE id=$1`, [
        actorId,
      ]),
    ).toEqual([{ roleTypeId: id }]);
    expect(
      await dbQuery(`SELECT * FROM "AppPermissions" WHERE "actorTypeId"=$1`, [
        actorId,
      ]),
    ).toEqual([]);
  } finally {
    await dbQuery(`DELETE FROM "ActorType" WHERE code=$1`, [actorCode]);
    await dbQuery(`DELETE FROM "RoleType" WHERE id=$1`, [id]);
  }
});
