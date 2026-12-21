import { Client } from "pg";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const migration = readFileSync(
  join(
    __dirname,
    "../prisma/migrations/20261211094500_migrate_actor_roles/migration.sql",
  ),
  "utf8",
);
const rollback = readFileSync(
  join(__dirname, "../scripts/rollback-actor-roles.sql"),
  "utf8",
);
const audit = readFileSync(
  join(__dirname, "../scripts/audit-actor-role-migration.sql"),
  "utf8",
);
const report = readFileSync(
  join(__dirname, "../scripts/check-actor-roles.sql"),
  "utf8",
);

describe("Reprise iso-droits des types d'acteurs (#3484)", () => {
  let client: Client;
  beforeEach(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    // Copies locales à cette connexion : jamais de migration de données des autres suites.
    for (const table of [
      "ActorType",
      "AppPermissions",
      "RoleType",
      "RolePermissions",
      "Actor",
    ]) {
      await client.query(
        `CREATE TEMP TABLE "${table}" (LIKE public."${table}" INCLUDING ALL)`,
      );
    }
    await client.query("SET search_path = pg_temp, public");
    await client.query(`
      INSERT INTO "ActorType" (id, code, label, "isDefault") VALUES
        ('legacy-a', 'RSSI', 'RSSI', false), ('legacy-b', 'ARCHI', 'Architecte', false),
        ('legacy-default', 'DEFAULT', 'Défaut', true), ('empty-type', 'EMPTY', 'Sans matrice', false);
      INSERT INTO "AppPermissions" ("actorTypeId", "AppRead", "AppWrite", "ActorRead", "ActorWrite", "ComplianceRead", "ComplianceWrite", "HostingRead", "HostingWrite", "MetadataRead", "RelationRead", "RelationWrite", "LinkRead", "LinkWrite")
        SELECT id, true, false, false, false, true, id = 'legacy-a', false, false, false, false, false, false, false
        FROM "ActorType" WHERE id <> 'empty-type';
      INSERT INTO "RoleType" (id, code, label, "updatedAt") VALUES ('existing-role', 'EXISTING', 'Existant', CURRENT_TIMESTAMP);
      INSERT INTO "RolePermissions" ("roleTypeId", "TechnologyWrite") VALUES ('existing-role', true);
      INSERT INTO "ActorType" (id, code, label, "roleTypeId") VALUES ('linked-type', 'LINKED', 'Déjà lié', 'existing-role');
      INSERT INTO "Actor" (id, "actorTypeId", email) VALUES ('assignment', 'legacy-a', 'actor@example.test');
    `);
  });
  afterEach(async () => {
    await client.end();
  });

  it("produit le rapport initial avant même la création de la colonne de rattachement", async () => {
    await client.query('ALTER TABLE "ActorType" DROP COLUMN "roleTypeId"');
    const results = (await client.query(report)) as unknown as {
      rows: unknown[];
    }[];
    expect(results[0].rows).toEqual([
      { actor_types: "5", linked_actor_types: "0", default_actor_types: "1" },
    ]);
    expect(results[2].rows).toHaveLength(5);
  });

  it("conserve toutes les matrices, le défaut et les affectations, puis revient à l'état initial", async () => {
    const before = (await client.query('SELECT * FROM "ActorType" ORDER BY id'))
      .rows;
    const matrices = (
      await client.query(
        'SELECT * FROM "AppPermissions" ORDER BY "actorTypeId"',
      )
    ).rows;
    await client.query(migration);
    expect(
      (
        await client.query(
          'SELECT count(*)::int AS n FROM "ActorType" WHERE "roleTypeId" IS NULL',
        )
      ).rows[0].n,
    ).toBe(0);
    expect(
      (
        await client.query(
          'SELECT * FROM "AppPermissions" ORDER BY "actorTypeId"',
        )
      ).rows,
    ).toEqual(matrices);
    expect(
      (await client.query('SELECT "actorTypeId" FROM "Actor"')).rows,
    ).toEqual([{ actorTypeId: "legacy-a" }]);
    expect(
      (
        await client.query(
          'SELECT "TechnologyWrite" FROM "RolePermissions" WHERE "roleTypeId" = $1',
          ["existing-role"],
        )
      ).rows[0].TechnologyWrite,
    ).toBe(true);
    const reports = (await client.query(report)) as unknown as {
      rows: unknown[];
    }[];
    expect(reports[reports.length - 1].rows).toEqual([]);
    expect((await client.query(audit)).rows).toEqual([]);
    expect(
      (
        await client.query('SELECT "isSystem" FROM "RoleType" WHERE id = $1', [
          "legacy-3484-legacy-default",
        ])
      ).rows[0].isSystem,
    ).toBe(true);
    await client.query(rollback);
    expect(
      (await client.query('SELECT * FROM "ActorType" ORDER BY id')).rows,
    ).toEqual(before);
    expect((await client.query('SELECT id FROM "RoleType"')).rows).toEqual([
      { id: "existing-role" },
    ]);
  });

  it("refuse le retour arrière dès qu'une matrice a évolué", async () => {
    await client.query(migration);
    await client.query(
      'UPDATE "RolePermissions" SET "ComplianceWrite" = false WHERE "roleTypeId" = $1',
      ["legacy-3484-legacy-a"],
    );
    await expect(client.query(rollback)).rejects.toThrow("Rollback refused");
    await client.query("ROLLBACK");
    expect(
      (
        await client.query(
          'SELECT "roleTypeId" FROM "ActorType" WHERE id = $1',
          ["legacy-a"],
        )
      ).rows[0].roleTypeId,
    ).toBe("legacy-3484-legacy-a");
  });

  it("annule toute la migration en cas de collision d'identifiant", async () => {
    await client.query(
      `INSERT INTO "RoleType" (id, code, label, "updatedAt") VALUES ('legacy-3484-legacy-a', 'COLLISION', 'Collision', CURRENT_TIMESTAMP)`,
    );
    await expect(client.query(migration)).rejects.toThrow();
    await client.query("ROLLBACK");
    expect(
      (
        await client.query(
          'SELECT count(*)::int AS n FROM "ActorType" WHERE "roleTypeId" IS NULL',
        )
      ).rows[0].n,
    ).toBe(4);
  });

  it.each(["supprimé", "partagé", "renommé", "dont la description a changé"])(
    "refuse un rôle %s depuis la reprise",
    async (scenario) => {
      await client.query(migration);
      if (scenario === "supprimé") {
        await client.query(
          'UPDATE "ActorType" SET "roleTypeId" = NULL WHERE id = $1',
          ["legacy-a"],
        );
        await client.query('DELETE FROM "RoleType" WHERE id = $1', [
          "legacy-3484-legacy-a",
        ]);
      } else if (scenario === "partagé") {
        await client.query(
          'UPDATE "ActorType" SET "roleTypeId" = $1 WHERE id = $2',
          ["legacy-3484-legacy-a", "linked-type"],
        );
      } else {
        await client.query(
          scenario === "renommé"
            ? 'UPDATE "RoleType" SET label = $1 WHERE id = $2'
            : 'UPDATE "RoleType" SET description = $1 WHERE id = $2',
          ["Évolution métier", "legacy-3484-legacy-a"],
        );
      }
      expect((await client.query(audit)).rows).toEqual([
        { actorTypeId: "legacy-a", roleTypeId: "legacy-3484-legacy-a" },
      ]);
      await expect(client.query(rollback)).rejects.toThrow("Rollback refused");
      await client.query("ROLLBACK");
    },
  );
});
