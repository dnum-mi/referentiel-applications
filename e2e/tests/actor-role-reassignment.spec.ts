import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { AdminPage, loginAs } from "../pom";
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
    const admin = new AdminPage(page);
    await admin.open();
    await admin.openPermsMatrixTab();
    const dialog = page.getByRole("dialog", {
      name: "Modifier le rôle d’un type d’acteur",
    });
    async function preview() {
      await page
        .getByRole("button", { name: "Modifier le rôle d’un type d’acteur" })
        .click();
      await dialog.getByLabel("Type d’acteur").selectOption(type);
      await dialog.getByLabel("Nouveau rôle").selectOption(technology);
      await dialog.getByRole("button", { name: "Prévisualiser" }).click();
      await expect(
        dialog.getByText("Technologie - Écriture", { exact: true }),
      ).toBeVisible();
      await expect(
        dialog.getByText("Conformités - Écriture", { exact: true }),
      ).toBeVisible();
      for (const index of [1, 2])
        await expect(
          dialog.getByText(`E2E Architecture ${index} — 1 affectation`, {
            exact: true,
          }),
        ).toBeVisible();
    }
    await preview();
    await dialog.getByRole("button", { name: "Annuler" }).click();
    await expect(dialog).toBeHidden();
    expect(await role()).toEqual([{ roleTypeId: compliance }]);
    const row = page.getByTestId(`app-perms-row-${type}`);
    await expect(row.getByTestId("inherited-Compliance")).toHaveText("RW");
    await preview();
    await dialog
      .getByRole("button", { name: "Confirmer le changement de rôle" })
      .click();
    await expect(dialog).toBeHidden();
    await expect(row.getByTestId("inherited-Compliance")).toHaveText("RO");
    await expect(row.getByTestId("inherited-Technology")).toHaveText("RW");
    expect(await role()).toEqual([{ roleTypeId: technology }]);
    await page.getByTestId("app-perms-history-btn").click();
    const audit = page
      .getByTestId("app-perms-matrix-history-table")
      .getByRole("row")
      .filter({ hasText: type });
    await expect(audit).toContainText("Rattachement du type d’acteur");
    await expect(audit).toContainText("E2E Architecte technique");
    await expect(audit).toContainText("Conformité → Technologies");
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
