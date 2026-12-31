import { initialRolePermissions } from "src/roleType/initial-role-permissions";
import { randomUUID } from "node:crypto";
import { Roles } from "@prisma/client";
import request from "supertest";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("Réaffectation du rôle d’un type d’acteur (#3480)", () => {
  const app = setupTestSuite();
  const prisma = getPrismaClient();
  let admin: string;
  let adminId: string;
  let visitor: string;
  let email: string;
  let compliance: string;
  let tech: string;
  const suffix = randomUUID();
  beforeAll(async () => {
    const author = await UserFaker.create({ role: Roles.ADMIN });
    const actor = await UserFaker.create({ role: Roles.VISITOR });
    admin = getToken(author);
    adminId = author.id;
    visitor = getToken(actor);
    email = actor.email;
    for (const domain of ["Compliance", "Technology"]) {
      const role = await prisma.roleType.create({
        data: {
          code: domain + suffix,
          label: domain,
          permissions: {
            create: {
              ComplianceRead: true,
              TechnologyRead: true,
              ComplianceWrite: domain === "Compliance",
              TechnologyWrite: domain === "Technology",
            },
          },
        },
      });
      if (domain === "Compliance") compliance = role.id;
      else tech = role.id;
    }
  });
  const preview = (id: string, roleTypeId: string, token = admin) =>
    request(app().getHttpServer())
      .post(`/actorTypes/${id}/role/preview`)
      .set("Authorization", `Bearer ${token}`)
      .send({ roleTypeId });
  const confirm = (id: string, body: object, token = admin) =>
    request(app().getHttpServer())
      .patch(`/actorTypes/${id}/role`)
      .set("Authorization", `Bearer ${token}`)
      .send(body);
  const logs = (id: string) =>
    prisma.metadata.findMany({
      where: { description: { contains: id }, action: "update" },
    });

  it("remplace les droits sur deux applications, conserve les affectations et journalise une seule confirmation", async () => {
    const type = await prisma.actorType.create({
      data: {
        label: "<Architecte>",
        code: suffix,
        description: "Qualification métier",
        roleTypeId: compliance,
      },
    });
    const apps = await Promise.all(
      ["A", "B"].map((label) =>
        prisma.application.create({
          data: { label, description: "Recette", quality: 100 },
        }),
      ),
    );
    for (const application of apps) {
      await prisma.actor.create({
        data: { applicationId: application.id, actorTypeId: type.id, email },
      });
    }
    const assignments = () =>
      prisma.actor.findMany({
        where: { actorTypeId: type.id },
        orderBy: { id: "asc" },
      });
    const before = await assignments();
    async function checkRights(gained: string, lost: string) {
      for (const application of apps) {
        const res = await request(app().getHttpServer())
          .get(`/applications/${application.id}/my-perms`)
          .set("Authorization", `Bearer ${visitor}`)
          .expect(200);
        expect(res.body).toContain(gained);
        expect(res.body).not.toContain(lost);
      }
    }

    const read = await preview(type.id, tech).expect(200);
    expect(read.body).toMatchObject({
      gains: ["Technologie - Écriture"],
      losses: ["Conformités - Écriture"],
      applications: apps.map(({ id, label }) => ({
        id,
        label,
        assignments: 1,
      })),
    });
    await checkRights("ComplianceWrite", "TechnologyWrite");
    expect(await logs(type.id)).toEqual([]);
    const patch = { roleTypeId: tech, revision: read.body.revision };
    await confirm(type.id, patch, visitor).expect(403);
    await confirm(type.id, patch).expect(204);
    await confirm(type.id, patch).expect(409);
    await checkRights("TechnologyWrite", "ComplianceWrite");
    expect(await assignments()).toEqual(before);
    expect(
      await prisma.actorType.findUnique({ where: { id: type.id } }),
    ).toEqual({ ...type, roleTypeId: tech });
    const entries = await logs(type.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      createdById: adminId,
      applicationId: null,
    });
    expect(entries[0].description).toContain("&lt;Architecte&gt;");
    expect(entries[0].description).toContain(
      `Compliance (Compliance${suffix}) → Technology (Technology${suffix})`,
    );
  });

  it("prévisualise et confirme la réaffectation à un rôle migré (#3484)", async () => {
    const role = await prisma.roleType.findFirstOrThrow({
      where: { isSystem: false, id: { startsWith: "legacy-3484-" } },
    });
    const type = await prisma.actorType.create({
      data: { label: "Réaffectation après migration", roleTypeId: compliance },
    });
    try {
      const read = await preview(type.id, role.id).expect(200);
      expect(read.body.nextRole).toContain(role.code);
      await confirm(type.id, {
        roleTypeId: role.id,
        revision: read.body.revision,
      }).expect(204);
      expect(
        await prisma.actorType.findUniqueOrThrow({ where: { id: type.id } }),
      ).toMatchObject({ roleTypeId: role.id });
    } finally {
      await prisma.actorType.delete({ where: { id: type.id } });
    }
  });

  it("exige un aperçu à jour et refuse les entrées invalides sans écrire", async () => {
    const type = await prisma.actorType.create({
      data: { label: "Historique" },
    });
    await preview(type.id, tech, visitor).expect(403);
    await preview(randomUUID(), tech).expect(404);
    await preview(type.id, randomUUID()).expect(404);
    await preview(type.id, "invalide").expect(400);
    await preview(type.id, "legacy-3484-").expect(400);
    await preview(type.id, "legacy-3484-inconnu").expect(404);
    await confirm(type.id, { roleTypeId: tech }).expect(400);
    const read = await preview(type.id, tech).expect(200);
    expect(read.body).toMatchObject({
      currentRole: "Matrice propre au type d’acteur",
      losses: [],
      applications: [],
    });
    const application = await prisma.application.create({
      data: { label: "Nouvelle affectation", description: "", quality: 100 },
    });
    await prisma.actor.create({
      data: { actorTypeId: type.id, applicationId: application.id, email },
    });
    await confirm(type.id, {
      roleTypeId: tech,
      revision: read.body.revision,
    }).expect(409);
    expect(
      (await prisma.actorType.findUniqueOrThrow({ where: { id: type.id } }))
        .roleTypeId,
    ).toBeNull();
    expect(await logs(type.id)).toEqual([]);
  });

  it("compare une matrice historique et un rôle sans permissions, sans réactiver les anciens droits", async () => {
    const type = await prisma.actorType.create({
      data: {
        label: "Historique",
        appPermissions: {
          create: { ...initialRolePermissions, ActorWrite: true },
        },
      },
    });
    const empty = await prisma.roleType.create({
      data: { code: randomUUID(), label: "Vide" },
    });
    const read = await preview(type.id, empty.id).expect(200);
    expect(read.body.losses).toContain("Acteurs - Écriture");
    await confirm(type.id, {
      roleTypeId: empty.id,
      revision: read.body.revision,
    }).expect(204);
    const next = await preview(type.id, tech).expect(200);
    expect(next.body.losses).toEqual([]);
    const application = await prisma.application.create({
      data: { label: "A", description: "", quality: 100 },
    });
    await prisma.actor.create({
      data: { actorTypeId: type.id, applicationId: application.id, email },
    });
    const res = await request(app().getHttpServer())
      .get(`/applications/${application.id}/my-perms`)
      .set("Authorization", `Bearer ${visitor}`)
      .expect(200);
    expect(res.body).not.toContain("ActorWrite");
  });
});
