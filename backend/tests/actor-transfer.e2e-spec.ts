import { ConflictException } from "@nestjs/common";
import { ActorTypeService } from "src/actorType/actorType.service";
import { initialRolePermissions } from "src/roleType/initial-role-permissions";
import { randomUUID } from "node:crypto";
import { Roles } from "@prisma/client";
import request from "supertest";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("Réaffectation des acteurs par type", () => {
  const app = setupTestSuite();
  const prisma = getPrismaClient();
  const server = () => request(app().getHttpServer());
  let token: string;
  let adminId: string;
  let system: string;
  beforeAll(async () => {
    const admin = await UserFaker.create({ role: Roles.ADMIN });
    token = getToken(admin);
    adminId = admin.id;
    system = (
      await prisma.actorType.findFirstOrThrow({ where: { isDefault: true } })
    ).id;
  });

  async function fixture() {
    const role = await prisma.roleType.create({
      data: {
        code: randomUUID(),
        label: "Rôle de transfert",
        permissions: { create: { ComplianceRead: true } },
      },
    });
    const source = await prisma.actorType.create({
      data: { code: randomUUID(), label: "Source", roleTypeId: role.id },
    });
    const target = await prisma.actorType.create({
      data: {
        label: "Cible",
        appPermissions: {
          create: { ...initialRolePermissions, HostingRead: true },
        },
      },
    });
    const organization = await prisma.organization.create({
      data: { path: randomUUID() },
    });
    const application = await prisma.application.create({
      data: { label: "Alpha", description: randomUUID(), quality: 100 },
    });
    const email = `${randomUUID()}@example.test`;
    const base = { actorTypeId: source.id, applicationId: application.id };
    const actor = await prisma.actor.create({ data: { ...base, email } });
    const group = await prisma.actor.create({
      data: { ...base, isGroup: true, organizationId: organization.id },
    });
    return { source, target, role, actor, group, application };
  }
  const auth = (value: string) => ({ Authorization: `Bearer ${value}` });
  const preview = (
    id: string,
    targetTypeId: string,
    deleteSource = false,
    user = token,
  ) =>
    server()
      .post(`/actorTypes/${id}/actors/preview`)
      .set(auth(user))
      .send({ targetTypeId, deleteSource });
  const confirm = (
    id: string,
    targetTypeId: string,
    revision: string,
    deleteSource = false,
    user = token,
  ) =>
    server()
      .patch(`/actorTypes/${id}/actors`)
      .set(auth(user))
      .send({ targetTypeId, deleteSource, revision });

  it.each([true, false])(
    "conserve les acteurs, les liens et les rôles (suppression du type : %s)",
    async (deleteSource) => {
      const { source, target, application, role, actor, group } =
        await fixture();
      const orphan = await prisma.actor.create({
        data: { actorTypeId: source.id },
      });
      const list = await server()
        .get("/actorTypes/admin/list")
        .set(auth(token))
        .expect(200);
      expect(list.body).toContainEqual({ ...source, actorCount: 3 });
      const { body } = await preview(source.id, target.id, deleteSource).expect(
        200,
      );
      expect(body).toMatchObject({
        groups: 1,
        individuals: 2,
        withoutApplication: 1,
        conflicts: [],
        applications: [{ id: application.id, label: "Alpha", assignments: 2 }],
        gains: ["Hébergements - Lecture"],
        losses: ["Conformités - Lecture"],
      });
      expect(JSON.stringify(body)).not.toContain(actor.email);
      await confirm(source.id, target.id, body.revision, !deleteSource).expect(
        409,
      );
      expect(
        await prisma.actor.count({ where: { actorTypeId: source.id } }),
      ).toBe(3);
      await confirm(source.id, target.id, body.revision, deleteSource).expect(
        204,
      );
      const moved = await prisma.actor.findMany({
        where: { actorTypeId: target.id },
      });
      expect(moved).toEqual(
        expect.arrayContaining(
          [actor, group, orphan].map((a) => ({ ...a, actorTypeId: target.id })),
        ),
      );
      expect(
        await prisma.actorType.findUnique({ where: { id: source.id } }),
      ).toEqual(deleteSource ? null : source);
      expect(
        await prisma.roleType.findUnique({ where: { id: role.id } }),
      ).toEqual(role);
      expect(
        await prisma.metadata.count({
          where: {
            actorId: { in: moved.map((a) => a.id) },
            createdById: adminId,
          },
        }),
      ).toBe(3);
      const history = await server()
        .get("/actorTypes/perms-matrix/history")
        .set(auth(token))
        .expect(200);
      expect(history.body).toContainEqual(
        expect.objectContaining({
          details: {
            operation: "actorsTransferred",
            objects: [
              expect.objectContaining({
                id: source.id,
                changes: expect.arrayContaining([
                  expect.objectContaining({
                    before: source.id,
                    after: target.id,
                  }),
                ]),
              }),
            ],
          },
        }),
      );
      await confirm(source.id, target.id, body.revision, deleteSource).expect(
        deleteSource ? 404 : 409,
      );
    },
  );

  it("annule les réaffectations et leur historique si la suppression finale échoue", async () => {
    const { source, target, actor } = await fixture();
    const { body } = await preview(source.id, target.id, true).expect(200);
    const remove = jest
      .spyOn(app().get(ActorTypeService), "deleteInTransaction")
      .mockRejectedValueOnce(new ConflictException());
    try {
      await confirm(source.id, target.id, body.revision, true).expect(409);
      expect(remove).toHaveBeenCalledTimes(1);
      expect(
        await prisma.actor.count({ where: { actorTypeId: source.id } }),
      ).toBe(2);
      expect(
        await prisma.metadata.count({ where: { actorId: actor.id } }),
      ).toBe(0);
      expect(
        await prisma.metadata.count({
          where: {
            permissionAudit: {
              path: ["objects", "0", "id"],
              equals: source.id,
            },
          },
        }),
      ).toBe(0);
    } finally {
      remove.mockRestore();
    }
  });

  it("n’applique qu’une seule des deux confirmations simultanées", async () => {
    const { source, target, actor } = await fixture();
    const { body } = await preview(source.id, target.id).expect(200);
    const send = () => confirm(source.id, target.id, body.revision);
    const results = await Promise.all([send(), send()]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    expect(await prisma.metadata.count({ where: { actorId: actor.id } })).toBe(
      1,
    );
  });

  it("distingue deux applications et un type sans matrice, même pour la même personne", async () => {
    const { source, actor } = await fixture();
    const target = await prisma.actorType.create({
      data: { label: "Sans matrice" },
    });
    const beta = await prisma.application.create({
      data: { label: "Bêta", description: randomUUID(), quality: 100 },
    });
    await prisma.actor.createMany({
      data: [
        {
          applicationId: beta.id,
          actorTypeId: source.id,
          email: "beta@example.test",
        },
        { applicationId: beta.id, actorTypeId: target.id, email: actor.email },
      ],
    });
    const { body } = await preview(source.id, target.id).expect(200);
    expect(body.applications.map((app) => app.label)).toEqual([
      "Alpha",
      "Bêta",
    ]);
    expect(body.gains).toEqual([]);
    expect(body.conflicts).toEqual([]);
  });

  it("détecte un changement d’identité à effectif égal et une modification des droits", async () => {
    const { source, target, actor, role } = await fixture();
    const first = await preview(source.id, target.id).expect(200);
    await prisma.actor.update({
      where: { id: actor.id },
      data: { email: "autre@example.test" },
    });
    await confirm(source.id, target.id, first.body.revision).expect(409);
    const second = await preview(source.id, target.id).expect(200);
    await prisma.rolePermissions.update({
      where: { roleTypeId: role.id },
      data: { ComplianceRead: false },
    });
    await confirm(source.id, target.id, second.body.revision).expect(409);
    expect(
      await prisma.actor.count({ where: { actorTypeId: target.id } }),
    ).toBe(0);
    expect(await prisma.metadata.count({ where: { actorId: actor.id } })).toBe(
      0,
    );
  });

  it.each(["email", "groupe", "source"])(
    "bloque les doublons par application sans effacer de fiche (%s)",
    async (kind) => {
      const { source, target, actor, group } = await fixture();
      const duplicate =
        kind === "groupe"
          ? { isGroup: true, organizationId: group.organizationId }
          : { email: actor.email.toUpperCase() };
      await prisma.actor.create({
        data: {
          ...duplicate,
          applicationId: actor.applicationId,
          actorTypeId: kind === "source" ? source.id : target.id,
        },
      });
      const { body } = await preview(source.id, target.id, true).expect(200);
      expect(body.conflicts).toEqual(["Alpha"]);
      await confirm(source.id, target.id, body.revision, true).expect(409);
      expect(
        await prisma.actor.findUnique({ where: { id: actor.id } }),
      ).toEqual(actor);
      expect(
        await prisma.actor.findUnique({ where: { id: group.id } }),
      ).toEqual(group);
    },
  );

  it("refuse les types invalides, une source vide et les paramètres incomplets", async () => {
    const { source, target } = await fixture();
    await preview(source.id, source.id).expect(400);
    await preview(source.id, system).expect(400);
    await preview(system, target.id).expect(400);
    await preview(source.id, randomUUID()).expect(404);
    await preview(target.id, source.id).expect(409);
    await server()
      .post(`/actorTypes/${source.id}/actors/preview`)
      .set(auth(token))
      .send({ targetTypeId: target.id, deleteSource: "false" })
      .expect(400);
    await confirm(source.id, target.id, "invalide").expect(400);
  });

  it.each([Roles.READER, Roles.ADMIN])(
    "réserve la liste, l’aperçu et la confirmation à l’admin global (%s)",
    async (role) => {
      const { source, target, group } = await fixture();
      const user = await UserFaker.create({ role });
      if (role === Roles.ADMIN)
        await user.update({
          scopeOrganization: { connect: { id: group.organizationId } },
        });
      const restricted = getToken(user);
      await server()
        .get("/actorTypes/admin/list")
        .set(auth(restricted))
        .expect(403);
      await preview(source.id, target.id, false, restricted).expect(403);
      const { body } = await preview(source.id, target.id).expect(200);
      await confirm(
        source.id,
        target.id,
        body.revision,
        false,
        restricted,
      ).expect(403);
      expect(
        await prisma.actor.count({ where: { actorTypeId: source.id } }),
      ).toBe(2);
    },
  );
});
