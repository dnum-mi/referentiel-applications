import { Permission, Roles } from "@prisma/client";
import request from "supertest";
import { CheckPermissions } from "src/common/service/check-permissions.service";
import { QueryBuilderGroupActor } from "src/common/service/prisma-query-builder.service";
import { PrismaService } from "src/prisma/prisma.service";
import type { Requestor } from "src/user/entities/user.entity";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { ActorTypeFaker } from "./fakers/actor-type.faker";
import { ActorFaker } from "./fakers/actor.faker";
import { ApplicationFaker } from "./fakers/application.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("Héritage des rôles fonctionnels (#3481, #3482, #3483)", () => {
  const app = setupTestSuite();
  const prisma = getPrismaClient();
  const roleIds: string[] = [];
  const typeIds: string[] = [];
  const applicationIds: string[] = [];
  let user: Requestor;
  let checker: CheckPermissions;
  let firstType: string;
  let secondType: string;
  let firstApp: string;
  let otherApp: string;
  beforeAll(async () => {
    const admin = await UserFaker.create({ role: Roles.ADMIN });
    const visitor = await UserFaker.create({ role: Roles.VISITOR });
    user = {
      ...visitor,
      permissions: [],
      additionalPermissions: [],
    } as Requestor;
    checker = new CheckPermissions(
      prisma as unknown as PrismaService,
      new QueryBuilderGroupActor(),
    );
    for (const i of [1, 2]) {
      const role = await prisma.roleType.create({
        data: {
          code: `INHERIT_${i}_${Date.now()}`,
          label: `Rôle ${i}`,
          permissions: {
            create: {
              ComplianceRead: true,
              TechnologyRead: true,
              TechnologyWrite: i === 2,
            },
          },
        },
      });
      roleIds.push(role.id);
      // Une ancienne matrice permissive ne doit pas compléter le rôle.
      const type = await ActorTypeFaker.create([Permission.ComplianceWrite]);
      await prisma.actorType.update({
        where: { id: type.id },
        data: { roleTypeId: role.id },
      });
      typeIds.push(type.id);
    }
    [firstType, secondType] = typeIds;
    firstApp = (await ApplicationFaker.create(admin)).id;
    otherApp = (await ApplicationFaker.create(admin)).id;
    applicationIds.push(firstApp, otherApp);
    await ActorFaker.link({
      userEmail: visitor.email.toUpperCase(),
      actorTypeId: firstType,
      applicationId: firstApp,
    });
    await ActorFaker.link({
      userEmail: visitor.email,
      actorTypeId: secondType,
      applicationId: firstApp,
    });
  });
  afterAll(async () => {
    await prisma.actor.deleteMany({ where: { actorTypeId: { in: typeIds } } });
    await prisma.application.deleteMany({
      where: { id: { in: applicationIds } },
    });
    await prisma.actorType.deleteMany({ where: { id: { in: typeIds } } });
    await prisma.roleType.deleteMany({ where: { id: { in: roleIds } } });
  });

  it("aligne my-perms avec l'autorisation API et refuse la même écriture hors périmètre", async () => {
    await prisma.rolePermissions.update({
      where: { roleTypeId: roleIds[0] },
      data: { ComplianceWrite: true },
    });
    try {
      const token = getToken(user);
      const permissions = await request(app().getHttpServer())
        .get(`/applications/${firstApp}/my-perms`)
        .set("Authorization", `Bearer ${token}`)
        .expect(200);
      expect(permissions.body).toContain(Permission.ComplianceWrite);
      await request(app().getHttpServer())
        .post(`/applications/${firstApp}/compliances`)
        .set("Authorization", `Bearer ${token}`)
        .send({ rgpd_has_aipd: true })
        .expect(200);
      await request(app().getHttpServer())
        .post(`/applications/${otherApp}/compliances`)
        .set("Authorization", `Bearer ${token}`)
        .send({ rgpd_has_aipd: true })
        .expect(403);
      expect(
        await prisma.compliance.count({ where: { applicationId: otherApp } }),
      ).toBe(0);
    } finally {
      await prisma.rolePermissions.update({
        where: { roleTypeId: roleIds[0] },
        data: { ComplianceWrite: false },
      });
    }
  });

  it("cumule et recalcule sans cache après retrait d'une affectation", async () => {
    const permissions = await checker.resolveAppPermissions(firstApp, user);
    expect(permissions).toContain(Permission.ComplianceRead);
    expect(permissions).toContain(Permission.TechnologyWrite);
    expect(permissions).not.toContain(Permission.ComplianceWrite);
    expect(
      await checker.can([Permission.TechnologyWrite], user, otherApp),
    ).toBe(false);
    await prisma.actor.deleteMany({ where: { actorTypeId: secondType } });
    expect(
      await checker.can([Permission.TechnologyWrite], user, firstApp),
    ).toBe(false);
    expect(await checker.can([Permission.ComplianceRead], user, firstApp)).toBe(
      true,
    );
    expect(
      await checker.can(
        [Permission.TechnologyWrite],
        { ...user, additionalPermissions: [Permission.TechnologyWrite] },
        firstApp,
      ),
    ).toBe(true);
    await prisma.rolePermissions.update({
      where: { roleTypeId: roleIds[0] },
      data: { TechnologyWrite: true },
    });
    expect(
      await checker.can([Permission.TechnologyWrite], user, firstApp),
    ).toBe(true);
    expect(
      await checker.can(
        [Permission.TechnologyWrite],
        { ...user, authLevel: { downgraded: true } } as Requestor,
        firstApp,
      ),
    ).toBe(false);
  });

  it("applique le rôle d'un acteur groupe uniquement sur son application", async () => {
    const root = `TEST/INHERIT/${Date.now()}`;
    const org = await prisma.organization.create({
      data: { path: `${root}/POLE_1` },
    });
    const actor = await prisma.actor.create({
      data: {
        actorTypeId: secondType,
        applicationId: firstApp,
        organizationId: org.id,
        isGroup: true,
      },
    });
    try {
      const groupUser = {
        ...user,
        email: "unassigned@example.test",
        organization: { ...org, path: `${org.path}/CHILD` },
      } as Requestor;
      expect(
        await checker.can([Permission.TechnologyWrite], groupUser, firstApp),
      ).toBe(true);
      expect(
        await checker.can([Permission.TechnologyWrite], groupUser, otherApp),
      ).toBe(false);
      const siblingUser = {
        ...groupUser,
        organization: { ...org, path: `${root}/POLE-1/CHILD` },
      };
      expect(
        await checker.can([Permission.TechnologyWrite], siblingUser, firstApp),
      ).toBe(false);
    } finally {
      await prisma.actor.delete({ where: { id: actor.id } });
      await prisma.organization.delete({ where: { id: org.id } });
    }
  });
});
