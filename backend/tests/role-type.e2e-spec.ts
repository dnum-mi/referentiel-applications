import type { RoleMatrixRowDto } from "src/roleType/dto/role-matrix.dto";
import { ActorTypeService } from "src/actorType/actorType.service";
import { ApplicationFaker } from "./fakers/application.faker";
import type { AppPermsMatrixHistoryDto } from "src/actorType/dto/app-perms-matrix-history.dto";
import { initialRolePermissions } from "src/roleType/initial-role-permissions";
import { RoleTypeService } from "../src/roleType/role-type.service";
import type { UserFakerReturnType } from "./fakers/user.faker";
import { waitForActionLog } from "./wait-for-action-log";
import { Roles } from "@prisma/client";
import request from "supertest";
import { OrganizationFaker } from "./fakers/organization.faker";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("Types de rôles fonctionnels — consultation, création et suppression", () => {
  const app = setupTestSuite();
  const prisma = getPrismaClient();
  const suffix = Date.now();

  const createdRoleIds: string[] = [];
  const createdActorTypeIds: string[] = [];

  let visitor: UserFakerReturnType;
  let reader: UserFakerReturnType;
  let contributor: UserFakerReturnType;
  let scopedAdmin: UserFakerReturnType;
  let globalAdmin: UserFakerReturnType;

  let VISITOR_TOKEN: string;
  let READER_TOKEN: string;
  let CONTRIBUTOR_TOKEN: string;
  let SCOPED_ADMIN_TOKEN: string;
  let GLOBAL_ADMIN_TOKEN: string;

  beforeAll(async () => {
    const scopeOrg = await OrganizationFaker.create({
      path: `E2E/ROLETYPE/DTNUM-${suffix}`,
    });

    visitor = await UserFaker.create({ role: Roles.VISITOR });
    reader = await UserFaker.create({ role: Roles.READER });
    contributor = await UserFaker.create({ role: Roles.CONTRIBUTOR });
    scopedAdmin = await UserFaker.create({ role: Roles.ADMIN });
    await scopedAdmin.update({
      scopeOrganization: { connect: { id: scopeOrg.id } },
    });
    globalAdmin = await UserFaker.create({ role: Roles.ADMIN });

    VISITOR_TOKEN = await getToken(visitor);
    READER_TOKEN = await getToken(reader);
    CONTRIBUTOR_TOKEN = await getToken(contributor);
    SCOPED_ADMIN_TOKEN = await getToken(scopedAdmin);
    GLOBAL_ADMIN_TOKEN = await getToken(globalAdmin);
  });

  afterAll(async () => {
    if (createdActorTypeIds.length > 0) {
      await prisma.actorType.deleteMany({
        where: { id: { in: createdActorTypeIds } },
      });
    }
    if (createdRoleIds.length > 0) {
      await prisma.roleType.deleteMany({
        where: { id: { in: createdRoleIds } },
      });
    }
  });

  it("refuse l'accès (403) aux profils non habilités (visiteur, lecteur, contributeur, administrateur scopé)", async () => {
    for (const token of [
      VISITOR_TOKEN,
      READER_TOKEN,
      CONTRIBUTOR_TOKEN,
      SCOPED_ADMIN_TOKEN,
    ]) {
      await request(app().getHttpServer())
        .get("/role-types")
        .set("Authorization", `Bearer ${token}`)
        .expect(403);

      await request(app().getHttpServer())
        .get("/role-types/permissions/matrix")
        .set("Authorization", `Bearer ${token}`)
        .expect(403);

      await request(app().getHttpServer())
        .patch("/role-types/permissions/matrix")
        .set("Authorization", `Bearer ${token}`)
        .send({ changes: [] })
        .expect(403);

      await request(app().getHttpServer())
        .get("/role-types/00000000-0000-0000-0000-000000000000")
        .set("Authorization", `Bearer ${token}`)
        .expect(403);

      await request(app().getHttpServer())
        .patch("/role-types/unknown/permissions")
        .set("Authorization", `Bearer ${token}`)
        .send({ MetadataRead: true })
        .expect(({ body }) => expect(body.code).toBe("PERMISSION_DENIED"))
        .expect(403);

      await request(app().getHttpServer())
        .delete("/role-types/00000000-0000-0000-0000-000000000000")
        .set("Authorization", `Bearer ${token}`)
        .expect(403);

      await request(app().getHttpServer())
        .post("/role-types")
        .set("Authorization", `Bearer ${token}`)
        .send({ code: `DENIED_${suffix}`, label: "Interdit" })
        .expect(403);
    }
  });

  it.each([
    { field: "code", body: { label: `Sans code ${suffix}` } },
    { field: "label", body: { code: `NO_LABEL_${suffix}` } },
  ])(
    "refuse la création sans $field et ne persiste aucun rôle",
    async ({ body }) => {
      await request(app().getHttpServer())
        .post("/role-types")
        .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
        .send(body)
        .expect(400);

      expect(await prisma.roleType.count({ where: body })).toBe(0);
    },
  );

  it("permet à un administrateur global de créer un rôle initialisé sans droit et refuse les codes en doublon (API et index PostgreSQL insensible à la casse)", async () => {
    const code = `CREATE_${suffix}`;
    const createRes = await request(app().getHttpServer())
      .post("/role-types")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .send({
        code: ` ${code} `,
        label: " Rôle créé via API ",
      })
      .expect(201);

    createdRoleIds.push(createRes.body.id);
    expect(createRes.body).toMatchObject({
      code,
      label: "Rôle créé via API",
      description: null,
      isSystem: false,
      actorTypesCount: 0,
      actorTypes: [],
    });
    expect(
      Object.values(createRes.body.permissions).every((v) => v === false),
    ).toBe(true);
    expect(createRes.body.permissions).not.toHaveProperty("AppWritePriority");
    expect(createRes.body.permissions).not.toHaveProperty("roleTypeId");

    const persisted = await prisma.roleType.findUniqueOrThrow({
      where: { code },
      include: { permissions: true, actorTypes: true },
    });
    expect(persisted).toMatchObject({
      id: createRes.body.id,
      label: "Rôle créé via API",
      permissions: initialRolePermissions,
      actorTypes: [],
    });

    // Doublon insensible à la casse via API -> 409 Conflict
    const conflictRes = await request(app().getHttpServer())
      .post("/role-types")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .send({
        code: code.toLowerCase(),
        label: "Doublon",
      })
      .expect(409);

    expect(conflictRes.body).toMatchObject({
      code: "DUPLICATE_ROLE_TYPE_CODE",
    });

    // Contrainte unique fonctionnelle PostgreSQL `RoleType_code_lower_idx` en cas d'écriture directe / concurrente
    await expect(
      prisma.roleType.create({
        data: { code: code.toLowerCase(), label: "Doublon SQL" },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("compare les codes littéralement, y compris les caractères spéciaux des motifs SQL", async () => {
    const server = request(app().getHttpServer());
    const auth = { Authorization: `Bearer ${GLOBAL_ADMIN_TOKEN}` };
    for (const separator of ["-", "_", "%", "\\"]) {
      const code = `LITERAL${separator}${suffix}`;
      const { body } = await server
        .post("/role-types")
        .set(auth)
        .send({ code, label: "Rôle distinct" })
        .expect(201);
      createdRoleIds.push(body.id);
      expect(body.code).toBe(code);
      const duplicate = await server
        .post("/role-types")
        .set(auth)
        .send({ code: code.toLowerCase(), label: "Doublon" })
        .expect(409);
      expect(duplicate.body.code).toBe("DUPLICATE_ROLE_TYPE_CODE");
    }
  });

  it("refuse même un rôle seul si un type est ajouté, retiré ou si ses droits changent après l’aperçu", async () => {
    const server = request(app().getHttpServer());
    const auth = { Authorization: `Bearer ${GLOBAL_ADMIN_TOKEN}` };
    const path = "/role-types/permissions/matrix";
    const role = await prisma.roleType.create({
      data: {
        code: `SINGLE_${suffix}`,
        label: "Rôle en révision",
        permissions: { create: { ComplianceRead: true } },
      },
    });
    createdRoleIds.push(role.id);
    async function preview() {
      const { body } = await server.get(path).set(auth).expect(200);
      const row = (body as RoleMatrixRowDto[]).find(
        (row) => row.id === role.id,
      )!;
      return {
        roleTypeId: role.id,
        revision: row.revision,
        permissions: { ComplianceWrite: true },
      };
    }
    async function rejectStale(change: Awaited<ReturnType<typeof preview>>) {
      await server
        .patch(path)
        .set(auth)
        .send({ changes: [change] })
        .expect(409)
        .expect(({ body }) => expect(body.code).toBe("ROLE_MATRIX_STALE"));
      const stored = await prisma.rolePermissions.findUniqueOrThrow({
        where: { roleTypeId: role.id },
      });
      expect(stored.ComplianceWrite).toBe(false);
    }
    const beforeAddition = await preview();
    const type = await prisma.actorType.create({
      data: { roleTypeId: role.id, label: "Ajout tardif" },
    });
    createdActorTypeIds.push(type.id);
    await rejectStale(beforeAddition);
    const beforeRemoval = await preview();
    await prisma.actorType.delete({ where: { id: type.id } });
    await rejectStale(beforeRemoval);
    const beforeEdit = await preview();
    await prisma.rolePermissions.update({
      where: { roleTypeId: role.id },
      data: { HostingRead: true },
    });
    await rejectStale(beforeEdit);
    const { body } = await server
      .patch(path)
      .set(auth)
      .send({ changes: [await preview()] })
      .expect(200);
    expect(body[0].permissions).toMatchObject({
      ComplianceWrite: true,
      HostingRead: true,
    });
  });

  it("confirme le lot et son journal ensemble, après révision des rattachements et des droits", async () => {
    const server = request(app().getHttpServer());
    const auth = { Authorization: `Bearer ${GLOBAL_ADMIN_TOKEN}` };
    const path = "/role-types/permissions/matrix";
    const [ssi, archi, witness] = await Promise.all(
      ["SSI", "ARCHI", "MOA"].map((label) =>
        prisma.roleType.create({
          data: {
            label,
            code: `BATCH_${label}_${suffix}`,
            permissions: {
              create: {
                ComplianceRead: true,
                ComplianceWrite: true,
                HostingRead: true,
                HostingWrite: true,
              },
            },
          },
        }),
      ),
    );
    const ids = [ssi.id, archi.id, witness.id];
    createdRoleIds.push(...ids);
    async function attach(roleTypeId: string, label: string) {
      const type = await prisma.actorType.create({
        data: { roleTypeId, label },
      });
      createdActorTypeIds.push(type.id);
      return type.id;
    }
    const ssiTypes = await Promise.all(
      ["RSSI", "CSN", "AQSSI"].map((label) => attach(ssi.id, label)),
    );
    const architectTypes = await Promise.all(
      ["Technique", "Fonctionnel"].map((label) => attach(archi.id, label)),
    );
    async function preview() {
      const { body } = await server.get(path).set(auth).expect(200);
      const rows = body as RoleMatrixRowDto[];
      return [ssi, archi].map(({ id }) => ({
        roleTypeId: id,
        revision: rows.find((row) => row.id === id)!.revision,
        permissions:
          id === ssi.id ? { ComplianceWrite: false } : { HostingWrite: false },
      }));
    }
    const confirm = (changes: unknown[]) =>
      server.patch(path).set(auth).send({ changes });
    const history = async () => {
      const { body } = await server
        .get("/actorTypes/perms-matrix/history")
        .set(auth)
        .expect(200);
      return (body as AppPermsMatrixHistoryDto[]).filter((row) =>
        row.details?.objects.some((obj) => ids.includes(obj.id)),
      );
    };
    const stored = () =>
      prisma.rolePermissions.findMany({
        where: { roleTypeId: { in: ids } },
        orderBy: { roleTypeId: "asc" },
      });
    const before = await stored();
    const original = await preview();
    for (const changes of [
      [],
      [null],
      [original[0], original[0]],
      [{ ...original[0], revision: "" }],
      ...[{}, null, { AppWritePriority: true }, { HostingRead: "true" }].map(
        (permissions) => [{ ...original[0], permissions }],
      ),
    ]) {
      await confirm(changes).expect(400);
    }
    ssiTypes.push(await attach(ssi.id, "Responsable sécurité"));
    await confirm(original)
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe("ROLE_MATRIX_STALE"));
    const refreshed = await preview();
    await confirm([
      refreshed[0],
      { ...refreshed[1], permissions: { ReportManage: true } },
    ]).expect(400);
    expect(await stored()).toEqual(before);
    expect(await history()).toEqual([]);

    const attempts = await Promise.all([
      confirm(refreshed),
      confirm([...refreshed].reverse()),
    ]);
    expect(attempts.map(({ status }) => status).sort()).toEqual([200, 409]);
    const result = attempts.find(({ status }) => status === 200)!
      .body as RoleMatrixRowDto[];
    expect(result).toHaveLength(2);
    const saved = result.find((row) => row.id === ssi.id)!;
    expect(saved.revision).not.toBe(refreshed[0].revision);
    expect(saved.actorTypes).toHaveLength(4);
    expect(
      result.find((row) => row.id === archi.id)!.permissions.HostingWrite,
    ).toBe(false);
    await confirm([refreshed[1]]).expect(409);
    expect(
      (await stored()).find((row) => row.roleTypeId === witness.id),
    ).toEqual(before.find((row) => row.roleTypeId === witness.id));
    for (const id of [...ssiTypes, ...architectTypes]) {
      const { body } = await server
        .get(`/actorTypes/${id}/inherited-permissions`)
        .set(auth)
        .expect(200);
      expect(body.permissions).toMatchObject({
        ComplianceWrite: architectTypes.includes(id),
        HostingWrite: ssiTypes.includes(id),
      });
    }
    const events = await history();
    expect(events).toHaveLength(2);
    for (const change of refreshed) {
      const entry = events.find(
        (row) => row.details.objects[0].id === change.roleTypeId,
      );
      expect(entry.changedByEmail).toBe(globalAdmin.email);
      expect(Date.parse(String(entry.createdAt))).toBeGreaterThanOrEqual(
        suffix - 1000,
      );
      expect(entry.details.operation).toBe("rolePermissions");
      expect(entry.details.objects[0].changes).toMatchObject([
        {
          field: Object.keys(change.permissions)[0],
          before: true,
          after: false,
        },
      ]);
    }
  });

  it("propage les droits aux deux types du rôle, protège les autres et journalise chaque changement", async () => {
    const [a, b] = await Promise.all(
      ["A", "B"].map((code) =>
        prisma.roleType.create({
          data: { code: `MATRIX_${code}_${suffix}`, label: `Rôle <${code}>` },
        }),
      ),
    );
    createdRoleIds.push(a.id, b.id);
    await prisma.rolePermissions.create({
      data: { roleTypeId: a.id, ComplianceRead: true, AppWritePriority: true },
    });
    const types = await Promise.all(
      [a, a, b].map((role, i) =>
        prisma.actorType.create({
          data: { label: `Type ${i} ${suffix}`, roleTypeId: role.id },
        }),
      ),
    );
    createdActorTypeIds.push(...types.map((type) => type.id));
    const server = app().getHttpServer();
    const auth = `Bearer ${GLOBAL_ADMIN_TOKEN}`;
    const patch = (body: object, id = a.id) =>
      request(server)
        .patch(`/role-types/${id}/permissions`)
        .set("Authorization", auth)
        .send(body);
    const matrices = async () => {
      const result = await request(server)
        .get("/actorTypes/perms-matrix")
        .set("Authorization", auth)
        .expect(200);
      return types.map((type) =>
        result.body.find(
          (row: { actorTypeId: string }) => row.actorTypeId === type.id,
        ),
      );
    };
    const before = await matrices();
    expect(before[2]).toMatchObject({
      ComplianceRead: false,
      ComplianceWrite: false,
    });
    await patch({}, "unknown").expect(404);
    for (const body of [
      { AppWritePriority: false },
      { MetadataWrite: true },
      { ComplianceWrite: null },
      { ActorWrite: "false" },
      { ActorWrite: true },
      { ReportManage: true },
      { ReportManage: true, ReportRead: true },
    ])
      await patch(body).expect(400);
    await patch({ AppRead: true, DataRead: true }, b.id).expect(200);
    await patch({ AppRead: false }, b.id).expect(400);
    await patch({ DataRead: false }, b.id).expect(400);
    await patch(
      { ReportRead: true, ReportPost: true, ReportManage: true },
      b.id,
    ).expect(200);
    const other = (await matrices())[2];

    for (const write of [true, false]) {
      const res = await patch({ ComplianceWrite: write }).expect(200);
      expect(res.body.permissions).toMatchObject({
        ComplianceWrite: write,
        ComplianceRead: true,
      });
      const rows = await matrices();
      expect(rows).toEqual([
        { ...before[0], ComplianceWrite: write },
        { ...before[1], ComplianceWrite: write },
        other,
      ]);
      await request(server)
        .patch("/actorTypes/perms-matrix")
        .set("Authorization", auth)
        .send(rows)
        .expect(200);
      await request(server)
        .patch("/actorTypes/perms-matrix")
        .set("Authorization", auth)
        .send([{ ...rows[0], ComplianceWrite: !write }])
        .expect(409);
      await patch({ ComplianceWrite: write }).expect(200);
    }
    const logs = await request(server)
      .get("/actorTypes/perms-matrix/history")
      .set("Authorization", auth)
      .expect(200);
    const history = logs.body.filter((log: { description: string }) =>
      log.description.includes(a.code),
    );
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      changedByEmail: globalAdmin.email,
      description: expect.stringContaining("Conformités - Écriture: Oui → Non"),
    });
    expect(history[1].description).toContain(
      "Conformités - Écriture: Non → Oui",
    );
    expect(history[1].description).toContain("Rôle &lt;A&gt;");
    await expect(
      app()
        .get(RoleTypeService)
        .updatePermissions(a.id, { ComplianceWrite: true }, "unknown-author"),
    ).rejects.toThrow();
    expect(
      await prisma.rolePermissions.findUniqueOrThrow({
        where: { roleTypeId: a.id },
      }),
    ).toMatchObject({ ComplianceWrite: false, AppWritePriority: true });
  });

  it("retrouve le cycle complet après suppression, avec l'auteur effectif et l'administrateur réel", async () => {
    const server = request(app().getHttpServer());
    const author = await UserFaker.create({ role: Roles.ADMIN });
    const admin = {
      Authorization: `Bearer ${GLOBAL_ADMIN_TOKEN}`,
      "x-impersonate-user-id": author.id,
    };
    const visitorAuth = { Authorization: `Bearer ${VISITOR_TOKEN}` };
    const code = `AUDIT_${suffix}`;
    const { body: role } = await server
      .post("/role-types")
      .set(admin)
      .send({ code, label: "Initial", description: "Mission" })
      .expect(201);
    createdRoleIds.push(role.id);
    const path = `/role-types/${role.id}`;
    for (let i = 0; i < 2; i++)
      await server
        .patch(path)
        .set(admin)
        .send({ label: "<b>Révisé</b>" })
        .expect(200);
    await server
      .patch(path + "/permissions")
      .set(visitorAuth)
      .send({ MetadataRead: true })
      .expect(403);
    for (let i = 0; i < 2; i++)
      await server
        .patch(path + "/permissions")
        .set(admin)
        .send({ MetadataRead: true })
        .expect(200);
    const { body: type } = await server
      .post("/actorTypes")
      .set(admin)
      .send({ label: "Pilote", roleTypeId: role.id })
      .expect(201);
    createdActorTypeIds.push(type.id);
    await server.delete(path).set(admin).expect(409);
    const replacement = await prisma.roleType.create({
      data: { code: `NEXT_${suffix}`, label: "Suivant" },
    });
    createdRoleIds.push(replacement.id);
    const assign = `/actorTypes/${type.id}/role`;
    const target = { roleTypeId: replacement.id };
    const { body: preview } = await server
      .post(assign + "/preview")
      .set(admin)
      .send(target)
      .expect(200);
    await server
      .patch(assign)
      .set(admin)
      .send({ ...target, revision: preview.revision })
      .expect(204);
    await server.delete(path).set(admin).expect(204);
    await server.delete(path).set(admin).expect(404);
    const actor = await prisma.actor.create({
      data: { actorTypeId: type.id, email: author.email },
    });
    try {
      await server.delete(`/actorTypes/${type.id}`).set(admin).expect(409);
    } finally {
      await prisma.actor.delete({ where: { id: actor.id } });
    }
    await server.delete(`/actorTypes/${type.id}`).set(admin).expect(204);
    await server.delete(`/actorTypes/${type.id}`).set(admin).expect(404);
    const historyPath = "/actorTypes/perms-matrix/history";
    await server.get(historyPath).set(visitorAuth).expect(403);
    const { body: history } = await server
      .get(historyPath)
      .set(admin)
      .expect(200);
    const events = (history as AppPermsMatrixHistoryDto[])
      .filter((row) => row.changedByEmail === author.email)
      .reverse();
    expect(events.map((row) => row.details?.operation)).toEqual([
      "roleCreated",
      "roleUpdated",
      "rolePermissions",
      "roleAssigned",
      "roleAssigned",
      "roleDeleted",
      "roleUnassigned",
    ]);
    for (const row of events) {
      expect(row.impersonatorEmail).toBe(globalAdmin.email);
      expect(Date.parse(String(row.createdAt))).toBeGreaterThanOrEqual(
        suffix - 1000,
      );
    }
    const [create, edit, perms, first, reassign, remove, unassign] = events.map(
      (row) => row.details!.objects[0],
    );
    const snapshot = {
      label: "Initial",
      description: "Mission",
      isSystem: false,
      ...initialRolePermissions,
    };
    expect(create).toMatchObject({ id: role.id, code, label: "Initial" });
    expect(remove).toMatchObject({ id: role.id, code, label: "<b>Révisé</b>" });
    expect(
      Object.fromEntries(create.changes.map((c) => [c.field, c.after])),
    ).toEqual(snapshot);
    expect(create.changes.every((c) => c.before === null)).toBe(true);
    expect(
      Object.fromEntries(remove.changes.map((c) => [c.field, c.before])),
    ).toEqual({ ...snapshot, label: "<b>Révisé</b>", MetadataRead: true });
    expect(remove.changes.every((c) => c.after === null)).toBe(true);
    expect(edit).toMatchObject({
      id: role.id,
      code,
      changes: [{ field: "label", before: "Initial", after: "<b>Révisé</b>" }],
    });
    expect(perms).toMatchObject({
      id: role.id,
      code,
      changes: [{ field: "MetadataRead", before: false, after: true }],
    });
    expect(first).toMatchObject({
      id: type.id,
      label: type.label,
      changes: [
        { field: "roleId", before: null, after: role.id },
        { field: "roleCode", before: null, after: code },
        { field: "roleLabel", before: null, after: "<b>Révisé</b>" },
      ],
    });
    expect(reassign).toMatchObject({
      id: type.id,
      label: type.label,
      changes: [
        { field: "roleId", before: role.id, after: replacement.id },
        { field: "roleCode", before: code, after: replacement.code },
        {
          field: "roleLabel",
          before: "<b>Révisé</b>",
          after: replacement.label,
        },
      ],
    });
    expect(unassign).toMatchObject({
      id: type.id,
      label: type.label,
      changes: [
        { field: "roleId", before: replacement.id, after: null },
        { field: "roleCode", before: replacement.code, after: null },
        { field: "roleLabel", before: replacement.label, after: null },
      ],
    });
    const entry = events[0].id;
    const metadataPath = `/metadatas/${entry}`;
    await server.get(metadataPath).set(visitorAuth).expect(403);
    await server
      .patch(metadataPath)
      .set(visitorAuth)
      .send({ description: "Modification" })
      .expect(404);
    await server.delete(metadataPath).set(visitorAuth).expect(404);
    await server.delete(metadataPath).set(admin).expect(404);
    const application = await ApplicationFaker.create(globalAdmin);
    const appPath = `/applications/${application.id}/metadatas`;
    const scoped = await server.get(appPath).set(admin).expect(200);
    expect(scoped.body.results.length).toBeGreaterThan(0);
    expect(
      scoped.body.results.every((row) => row.applicationId === application.id),
    ).toBe(true);
    await server
      .get(appPath + "/" + entry)
      .set(admin)
      .expect(404);
    expect(
      await prisma.metadata.findUnique({ where: { id: entry } }),
    ).toMatchObject({ createdById: author.id, impersonatorId: globalAdmin.id });
  });

  it("annule une création et une suppression si le journal refuse leur auteur", async () => {
    const roles = app().get(RoleTypeService);
    const data = { code: `ROLLBACK_${suffix}`, label: "Rôle libre" };
    await expect(roles.create(data, "auteur-inconnu")).rejects.toMatchObject({
      code: "P2003",
    });
    expect(await prisma.roleType.count({ where: { code: data.code } })).toBe(0);
    const role = await prisma.roleType.create({ data });
    createdRoleIds.push(role.id);
    await expect(roles.remove(role.id, "auteur-inconnu")).rejects.toMatchObject(
      { code: "P2003" },
    );
    expect(
      await prisma.roleType.findUnique({ where: { id: role.id } }),
    ).toEqual(role);
    const type = await prisma.actorType.create({
      data: { roleTypeId: role.id, label: "Type à conserver" },
    });
    createdActorTypeIds.push(type.id);
    const types = app().get(ActorTypeService);
    await expect(
      types.delete(type.id, { userId: "auteur-inconnu" }),
    ).rejects.toMatchObject({ code: "P2003" });
    expect(
      await prisma.actorType.findUnique({ where: { id: type.id } }),
    ).toEqual(type);
  });

  it("relit les anciennes descriptions globales et écarte les métadonnées applicatives", async () => {
    const application = await ApplicationFaker.create(globalAdmin);
    const old = {
      entity: "RoleType",
      id: "ancien",
      code: "HIST",
      before: { label: "A", description: null },
      after: { label: "&lt;B&gt;", description: null },
    };
    const data = {
      action: "update" as const,
      createdById: globalAdmin.id,
      description: JSON.stringify(old),
    };
    const legacy = await prisma.metadata.create({ data });
    const scoped = await prisma.metadata.create({
      data: { ...data, applicationId: application.id },
    });
    const matrix = await prisma.metadata.create({
      data: {
        ...data,
        description: "Modification de la matrice des droits\n**Pilote**",
      },
    });
    const response = await request(app().getHttpServer())
      .get("/actorTypes/perms-matrix/history")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);
    const entries = response.body as AppPermsMatrixHistoryDto[];
    expect(entries.find((e) => e.id === legacy.id)?.details).toMatchObject({
      operation: "roleUpdated",
      objects: [
        {
          id: "ancien",
          label: "<B>",
          changes: [{ field: "label", before: "A", after: "<B>" }],
        },
      ],
    });
    expect(entries.find((e) => e.id === matrix.id)).toMatchObject({
      description: "Modification de la matrice des droits\n<b>Pilote</b>",
    });
    expect(entries.some((e) => e.id === scoped.id)).toBe(false);
  });

  function removeRole(id: string) {
    return request(app().getHttpServer())
      .delete(`/role-types/${id}`)
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`);
  }

  it("supprime un rôle libre avec sa matrice et journalise son identifiant et son auteur", async () => {
    const { id } = await prisma.roleType.create({
      data: {
        code: `DELETE_${suffix}`,
        label: "Rôle libre",
        permissions: { create: { AppRead: true } },
      },
    });
    createdRoleIds.push(id);
    await removeRole(id).expect(204);
    expect(await prisma.roleType.findUnique({ where: { id } })).toBeNull();
    expect(
      await prisma.rolePermissions.findUnique({ where: { roleTypeId: id } }),
    ).toBeNull();
    const log = await waitForActionLog({
      userId: globalAdmin.id,
      method: "DELETE",
      path: `/role-types/${id}`,
      statusCode: 204,
    });
    expect(log).not.toBeNull();

    const missing = await removeRole(id).expect(404);
    expect(missing.body.code).toBe("ROLE_TYPE_NOT_FOUND");
  });

  it("refuse la suppression si un rattachement concurrent est validé pendant la confirmation", async () => {
    const { id } = await prisma.roleType.create({
      data: {
        code: `CONCURRENT_${suffix}`,
        label: "Rôle libre à l’ouverture",
        permissions: { create: { AppRead: true } },
      },
    });
    createdRoleIds.push(id);
    await request(app().getHttpServer())
      .get(`/role-types/${id}`)
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200)
      .expect(({ body }) => expect(body.actorTypesCount).toBe(0));

    // La clé étrangère prend un verrou sur le rôle jusqu’au commit du rattachement.
    // Attendre que le DELETE soit réellement en concurrence avant de le libérer.
    const { type, pending } = await prisma.$transaction(async (tx) => {
      const type = await tx.actorType.create({
        data: { label: "Type ajouté entre-temps", roleTypeId: id },
        select: { id: true, code: true, label: true },
      });
      createdActorTypeIds.push(type.id);
      const [{ pid }] = await tx.$queryRaw<
        { pid: number }[]
      >`SELECT pg_backend_pid() AS pid`;
      const pending = removeRole(id).then((response) => response);
      for (let attempt = 0; attempt < 100; attempt++) {
        const waiting = await prisma.$queryRaw<{ pid: number }[]>`
          SELECT pid FROM pg_stat_activity WHERE ${pid} = ANY(pg_blocking_pids(pid))
        `;
        if (waiting.length) return { type, pending };
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error("La suppression n’a pas attendu le rattachement");
    });

    const response = await pending;
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      code: "ROLE_TYPE_IN_USE",
      params: { actorTypes: [type] },
    });
    expect(
      await prisma.roleType.findUnique({
        where: { id },
        include: { actorTypes: true, permissions: true },
      }),
    ).toMatchObject({ actorTypes: [type], permissions: { AppRead: true } });
  });

  it("préserve les rôles système", async () => {
    const { id } = await prisma.roleType.create({
      data: { code: `SYSTEM_${suffix}`, label: "Rôle système", isSystem: true },
    });
    createdRoleIds.push(id);
    const response = await removeRole(id).expect(409);
    expect(response.body.code).toBe("ROLE_TYPE_SYSTEM");
    const type = await prisma.actorType.create({
      data: { label: "Profil lié", roleTypeId: id },
    });
    createdActorTypeIds.push(type.id);
    const refusal = await removeRole(id).expect(409);
    expect(refusal.body).toMatchObject({
      code: "ROLE_TYPE_SYSTEM",
      params: {
        actorTypes: [{ id: type.id, label: type.label, code: type.code }],
      },
    });
    expect(await prisma.roleType.count({ where: { id } })).toBe(1);
  });

  it("affiche dans la liste et dans le détail les permissions et le nombre de types d'acteurs associés (0 et 2)", async () => {
    const freeCode = `FREE_${suffix}`;
    const sharedCode = `SSI_${suffix}`;

    const freeRes = await request(app().getHttpServer())
      .post("/role-types")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .send({
        code: freeCode,
        label: "Rôle libre sans type d'acteur",
      })
      .expect(201);
    const freeRoleId: string = freeRes.body.id;
    createdRoleIds.push(freeRoleId);

    const sharedRes = await request(app().getHttpServer())
      .post("/role-types")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .send({
        code: sharedCode,
        label: "Sécurité des SI",
        description: "Rôle partagé entre RSI et ALS",
      })
      .expect(201);
    const sharedRoleId: string = sharedRes.body.id;
    createdRoleIds.push(sharedRoleId);

    const [rsi, als] = await Promise.all([
      prisma.actorType.create({
        data: {
          code: `RSI_${suffix}`.slice(0, 45),
          label: "Responsable Sécurité SI",
          roleTypeId: sharedRoleId,
        },
      }),
      prisma.actorType.create({
        data: {
          code: `ALS_${suffix}`.slice(0, 45),
          label: "Animateur Local Sécurité",
          roleTypeId: sharedRoleId,
        },
      }),
    ]);
    createdActorTypeIds.push(rsi.id, als.id);

    await prisma.rolePermissions.update({
      where: { roleTypeId: sharedRoleId },
      data: {
        AppRead: true,
        ComplianceRead: true,
        ComplianceWrite: true,
        MetadataRead: true,
      },
    });

    const listRes = await request(app().getHttpServer())
      .get("/role-types")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    const freeSummary = listRes.body.find(
      (r: { id: string }) => r.id === freeRoleId,
    );
    const sharedSummary = listRes.body.find(
      (r: { id: string }) => r.id === sharedRoleId,
    );

    expect(freeSummary).toEqual({
      id: freeRoleId,
      code: freeCode,
      label: "Rôle libre sans type d'acteur",
      description: null,
      isSystem: false,
      actorTypesCount: 0,
    });
    expect(sharedSummary).toEqual({
      id: sharedRoleId,
      code: sharedCode,
      label: "Sécurité des SI",
      description: "Rôle partagé entre RSI et ALS",
      isSystem: false,
      actorTypesCount: 2,
    });

    const detailRes = await request(app().getHttpServer())
      .get(`/role-types/${sharedRoleId}`)
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    expect(detailRes.body).toMatchObject({
      id: sharedRoleId,
      code: sharedCode,
      label: "Sécurité des SI",
      description: "Rôle partagé entre RSI et ALS",
      actorTypesCount: 2,
      permissions: {
        AppRead: true,
        AppWrite: false,
        ComplianceRead: true,
        ComplianceWrite: true,
        MetadataRead: true,
        HostingRead: false,
      },
    });
    expect(
      detailRes.body.actorTypes.map((at: { label: string }) => at.label),
    ).toEqual(["Animateur Local Sécurité", "Responsable Sécurité SI"]);

    const matrix = await request(app().getHttpServer())
      .get("/role-types/permissions/matrix")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);
    expect(matrix.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining(freeRes.body),
        expect.objectContaining(detailRes.body),
      ]),
    );
    expect(matrix.body).toHaveLength(listRes.body.length);

    const blocked = await removeRole(sharedRoleId).expect(409);
    expect(blocked.body).toMatchObject({ code: "ROLE_TYPE_IN_USE" });
    expect(blocked.body.params.actorTypes).toEqual(
      [als, rsi].map(({ id, code, label }) => ({ id, code, label })),
    );
    expect(
      await prisma.actorType.count({ where: { roleTypeId: sharedRoleId } }),
    ).toBe(2);

    // Contrainte d'intégrité référentielle ON DELETE RESTRICT tant que des ActorType y sont rattachés
    await expect(
      prisma.roleType.delete({ where: { id: sharedRoleId } }),
    ).rejects.toThrow();

    await request(app().getHttpServer())
      .get("/role-types/00000000-0000-0000-0000-000000000000")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(404);
  });
});
