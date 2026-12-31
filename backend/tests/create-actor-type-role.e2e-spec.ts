import { Permission, Roles } from "@prisma/client";
import request from "supertest";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { waitForActionLog } from "./wait-for-action-log";
import { setupTestSuite } from "./setup";

describe("Création d'un type d'acteur rattaché à un rôle (#3479)", () => {
  const app = setupTestSuite();
  const prisma = getPrismaClient();
  let token: string;
  let roleTypeId: string;
  const ids: string[] = [];
  beforeAll(async () => {
    token = await getToken(await UserFaker.create({ role: Roles.ADMIN }));
    const role = await prisma.roleType.create({
      data: {
        code: `ACTOR_${Date.now()}`,
        label: "Rôle SSI",
        permissions: {
          create: { ComplianceRead: true, ComplianceWrite: true },
        },
      },
    });
    roleTypeId = role.id;
  });
  afterAll(async () => {
    await prisma.actorType.deleteMany({ where: { id: { in: ids } } });
    await prisma.roleType.delete({ where: { id: roleTypeId } });
  });
  const create = (body: object, auth = token) =>
    request(app().getHttpServer())
      .post("/actorTypes")
      .set("Authorization", `Bearer ${auth}`)
      .send(body);

  it("crée, renomme puis supprime un type libre en conservant le rôle et ses droits", async () => {
    const before = await prisma.rolePermissions.findUniqueOrThrow({
      where: { roleTypeId },
    });
    const response = await create({
      code: `RSSI_${Date.now()}`,
      label: "Responsable SSI",
      roleTypeId,
    }).expect(201);
    ids.push(response.body.id);
    expect(response.body.roleTypeId).toBe(roleTypeId);
    expect(
      await prisma.appPermissions.findUnique({
        where: { actorTypeId: response.body.id },
      }),
    ).toBeNull();
    expect(
      await prisma.rolePermissions.findUniqueOrThrow({ where: { roleTypeId } }),
    ).toEqual(before);
    const reloaded = await request(app().getHttpServer())
      .get(`/actorTypes/${response.body.id}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(reloaded.body.roleTypeId).toBe(roleTypeId);
    const detail = await request(app().getHttpServer())
      .get(`/role-types/${roleTypeId}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(
      detail.body.actorTypes.map((type: { id: string }) => type.id),
    ).toContain(response.body.id);
    expect(detail.body.permissions.ComplianceWrite).toBe(true);
    const actorTypeId = response.body.id;
    const actor = await prisma.actor.create({
      data: {
        actorType: { connect: { id: actorTypeId } },
        email: "recette-ssi@example.test",
        application: {
          create: {
            label: "Recette SSI",
            description: "Test des affectations",
            quality: 100,
          },
        },
      },
    });
    const path = `/actorTypes/${actorTypeId}`;
    const admin = { Authorization: `Bearer ${token}` };
    const changes = {
      label: "Responsable sécurité",
      description: "Équipe SSI",
    };
    try {
      await request(app().getHttpServer())
        .patch(path)
        .set(admin)
        .send(changes)
        .expect(200);
      expect(
        await prisma.actor.findUniqueOrThrow({
          where: { id: actor.id },
          include: { actorType: true },
        }),
      ).toMatchObject({
        actorTypeId,
        applicationId: actor.applicationId,
        actorType: { ...changes, roleTypeId, code: response.body.code },
      });
      expect(
        await waitForActionLog({ method: "PATCH", path, statusCode: 200 }),
      ).not.toBeNull();
      await request(app().getHttpServer()).delete(path).set(admin).expect(409);
    } finally {
      await prisma.application.delete({ where: { id: actor.applicationId! } });
    }
    expect(
      await prisma.rolePermissions.findUniqueOrThrow({ where: { roleTypeId } }),
    ).toEqual(before);
    // La réaffectation doit passer par le parcours de confirmation dédié, pas le PATCH générique.
    await request(app().getHttpServer())
      .patch(path)
      .set(admin)
      .send({ roleTypeId })
      .expect(400);
    await request(app().getHttpServer()).delete(path).set(admin).expect(204);
    expect(
      await prisma.actorType.findUnique({ where: { id: actorTypeId } }),
    ).toBeNull();
    expect(
      await prisma.rolePermissions.findUniqueOrThrow({ where: { roleTypeId } }),
    ).toEqual(before);
  });

  it("rattache le type à un rôle issu de la migration sans dupliquer sa matrice (#3484)", async () => {
    const migrated = await prisma.roleType.findFirstOrThrow({
      where: { isSystem: false, id: { startsWith: "legacy-3484-" } },
    });
    const response = await create({
      label: "Type lié à un rôle repris",
      roleTypeId: migrated.id,
    }).expect(201);
    ids.push(response.body.id);
    expect(response.body.roleTypeId).toBe(migrated.id);
    expect(
      await prisma.appPermissions.count({
        where: { actorTypeId: response.body.id },
      }),
    ).toBe(0);
  });

  it("refuse le rôle absent, nul, multiple, mal formé ou inconnu sans création partielle", async () => {
    const label = `Invalide ${roleTypeId}`;
    const count = await prisma.actorType.count({ where: { label } });
    for (const fields of [
      {},
      { roleTypeId: null },
      { roleTypeId: [roleTypeId] },
      { roleTypeId: "unknown" },
      { roleTypeId: "legacy-3484-" },
      { roleTypeId: "legacy-3484-inconnu" },
      { roleTypeId: "00000000-0000-4000-8000-000000000000" },
    ]) {
      await create({ code: "INVALID", label, ...fields }).expect(400);
    }
    expect(await prisma.actorType.count({ where: { label } })).toBe(count);
  });

  it.each([Roles.VISITOR, Roles.READER, Roles.CONTRIBUTOR, Roles.ADMIN])(
    "refuse la création et le renommage au profil %s sans administration globale",
    async (role) => {
      const user = await UserFaker.create({
        role,
        // Une ancienne attribution individuelle ne doit pas rouvrir le catalogue.
        additionalPermissions:
          role === Roles.CONTRIBUTOR
            ? [Permission.ActorTypePost, Permission.ActorTypeManage]
            : [],
      });
      if (role === Roles.ADMIN) {
        const organization = await prisma.organization.create({
          data: { path: `scope-actor-types/${roleTypeId}` },
        });
        await user.update({
          scopeOrganization: { connect: { id: organization.id } },
        });
      }
      const auth = getToken(user);
      const body = { code: `TEST_${role}`, label: role, roleTypeId };
      await create(body, auth).expect(403);
      const { body: target } = await create(body).expect(201);
      ids.push(target.id);
      await request(app().getHttpServer())
        .patch(`/actorTypes/${target.id}`)
        .set("Authorization", `Bearer ${auth}`)
        .send({ label: "Interdit" })
        .expect(403);
      expect(
        await prisma.actorType.findUniqueOrThrow({ where: { id: target.id } }),
      ).toMatchObject({ label: role, roleTypeId });
    },
  );
});
