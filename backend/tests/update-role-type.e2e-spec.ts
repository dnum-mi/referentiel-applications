import { Roles } from "@prisma/client";
import request from "supertest";
import { RoleTypeService } from "src/roleType/role-type.service";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("Modification d'un type de rôle (#3476)", () => {
  const app = setupTestSuite();
  const prisma = getPrismaClient();
  let token: string;
  let adminId: string;
  let id: string;
  let actorTypeId: string;

  beforeAll(async () => {
    const admin = await UserFaker.create({ role: Roles.ADMIN });
    adminId = admin.id;
    token = await getToken(admin);
    const role = await prisma.roleType.create({
      data: {
        code: `EDIT_${Date.now()}`,
        label: "Ancien libellé",
        description: "Avant",
        permissions: {
          create: { ComplianceRead: true, ComplianceWrite: true },
        },
      },
    });
    id = role.id;
    actorTypeId = (
      await prisma.actorType.create({
        data: { label: `Acteur ${id}`, roleTypeId: id },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.actorType.delete({ where: { id: actorTypeId } });
    await prisma.roleType.delete({ where: { id } });
  });

  const patch = (body: object, auth = token) =>
    request(app().getHttpServer())
      .patch(`/role-types/${id}`)
      .set("Authorization", `Bearer ${auth}`)
      .send(body);

  it("conserve le code, la matrice et les rattachements et journalise l'auteur et les valeurs", async () => {
    const before = await prisma.roleType.findUniqueOrThrow({
      where: { id },
      include: { permissions: true, actorTypes: true },
    });
    const started = new Date();
    const response = await patch({
      label: " Nouveau libellé ",
      description: "Après",
    }).expect(200);
    expect(response.body).toMatchObject({
      label: "Nouveau libellé",
      description: "Après",
      code: before.code,
    });
    const after = await prisma.roleType.findUniqueOrThrow({
      where: { id },
      include: { permissions: true, actorTypes: true },
    });
    expect(after.permissions).toEqual(before.permissions);
    expect(after.actorTypes).toEqual(before.actorTypes);
    const log = await prisma.metadata.findFirstOrThrow({
      where: { createdById: adminId, description: { contains: id } },
    });
    expect(log.action).toBe("update");
    expect(log.createdAt.getTime()).toBeGreaterThanOrEqual(started.getTime());
    expect(log.permissionAudit).toMatchObject({
      operation: "roleUpdated",
      objects: [
        {
          id,
          code: before.code,
          changes: [
            {
              field: "label",
              before: "Ancien libellé",
              after: "Nouveau libellé",
            },
            { field: "description", before: "Avant", after: "Après" },
          ],
        },
      ],
    });
  });

  it("permet de vider la description et ne journalise pas une absence de changement", async () => {
    await patch({ description: null }).expect(200);
    const count = await prisma.metadata.count({
      where: { createdById: adminId, description: { contains: id } },
    });
    await patch({}).expect(200);
    expect(
      await prisma.metadata.count({
        where: { createdById: adminId, description: { contains: id } },
      }),
    ).toBe(count);
    expect(
      (await prisma.roleType.findUniqueOrThrow({ where: { id } })).description,
    ).toBeNull();
  });

  it("refuse les champs immuables et les valeurs invalides", async () => {
    for (const body of [
      { code: "CHANGED" },
      { permissions: {} },
      { actorTypes: [] },
      { isSystem: true },
      { label: null },
      { label: "  " },
      { label: "x".repeat(256) },
      { description: 12 },
    ]) {
      await patch(body).expect(400);
    }
    await request(app().getHttpServer())
      .patch("/role-types/00000000-0000-0000-0000-000000000000")
      .set("Authorization", `Bearer ${token}`)
      .send({ label: "Absent" })
      .expect(404);
  });

  it("refuse les profils sans habilitation", async () => {
    for (const role of [Roles.VISITOR, Roles.READER, Roles.CONTRIBUTOR]) {
      await patch(
        { label: "Interdit" },
        await getToken(await UserFaker.create({ role })),
      ).expect(403);
    }
  });

  it("annule la modification si la trace d'audit ne peut pas être écrite", async () => {
    const before = await prisma.roleType.findUniqueOrThrow({ where: { id } });
    await expect(
      app()
        .get(RoleTypeService)
        .update(id, { label: "Sans audit" }, "utilisateur-inconnu"),
    ).rejects.toThrow();
    expect(await prisma.roleType.findUniqueOrThrow({ where: { id } })).toEqual(
      before,
    );
  });
});
