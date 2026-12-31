import { Permission, Roles } from "@prisma/client";
import request from "supertest";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { ActorTypeFaker } from "./fakers/actor-type.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("Consultation des droits hérités (#3481)", () => {
  const app = setupTestSuite();
  const prisma = getPrismaClient();
  let token: string;
  let typeId: string;
  let roleId: string;
  beforeAll(async () => {
    token = getToken(await UserFaker.create({ role: Roles.ADMIN }));
    typeId = (await ActorTypeFaker.create([Permission.ComplianceWrite])).id;
    roleId = (
      await prisma.roleType.create({
        data: {
          code: `READ_${Date.now()}`,
          label: "Rôle SSI",
          permissions: { create: { ComplianceRead: true } },
        },
      })
    ).id;
    await prisma.actorType.update({
      where: { id: typeId },
      data: { roleTypeId: roleId },
    });
  });
  afterAll(async () => {
    await prisma.actorType.delete({ where: { id: typeId } });
    await prisma.roleType.delete({ where: { id: roleId } });
  });
  const read = (id = typeId, auth = token) =>
    request(app().getHttpServer())
      .get(`/actorTypes/${id}/inherited-permissions`)
      .set("Authorization", `Bearer ${auth}`);

  it("affiche le rôle source, protège l'ancienne écriture et ne reprend pas la matrice historique", async () => {
    const result = await read().expect(200);
    expect(result.body).toMatchObject({
      source: "role",
      role: { id: roleId, label: "Rôle SSI" },
      permissions: { ComplianceRead: true, ComplianceWrite: false },
    });
    await request(app().getHttpServer())
      .patch("/actorTypes/perms-matrix")
      .set("Authorization", `Bearer ${token}`)
      .send([
        {
          ...result.body.permissions,
          actorTypeId: typeId,
          ComplianceWrite: true,
        },
      ])
      .expect(409);
  });
  it("contrôle l'habilitation de lecture et les types absents", async () => {
    await read(
      typeId,
      getToken(await UserFaker.create({ role: Roles.VISITOR })),
    ).expect(403);
    await read("missing").expect(404);
  });
  it("identifie la source historique, puis un rôle sans matrice comme n'accordant aucun droit", async () => {
    await prisma.actorType.update({
      where: { id: typeId },
      data: { roleTypeId: null },
    });
    expect((await read().expect(200)).body).toMatchObject({
      source: "legacy",
      role: null,
      permissions: { ComplianceWrite: true },
    });
    await prisma.actorType.update({
      where: { id: typeId },
      data: { roleTypeId: roleId },
    });
    await prisma.rolePermissions.delete({ where: { roleTypeId: roleId } });
    expect((await read().expect(200)).body.permissions.ComplianceWrite).toBe(
      false,
    );
  });
});
