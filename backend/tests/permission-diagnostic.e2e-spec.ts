import { randomUUID } from "node:crypto";
import { Permission, Roles, UserType } from "@prisma/client";
import request from "supertest";
import { CheckPermissions } from "src/common/service/check-permissions.service";
import { principalToPermissions } from "src/permissions/role-to-permissions";
import { PermissionDiagnosticDto } from "src/user/dto/permission-diagnostic.dto";
import { ApplicationFaker } from "./fakers/application.faker";
import { OrganizationFaker } from "./fakers/organization.faker";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("Diagnostic des droits effectifs (#3486)", () => {
  const app = setupTestSuite();
  const prisma = getPrismaClient();
  let token: string;
  let admin: Awaited<ReturnType<typeof UserFaker.create>>;
  let target: Awaited<ReturnType<typeof UserFaker.create>>;
  let a: Awaited<ReturnType<typeof ApplicationFaker.create>>;
  let b: typeof a;
  let actorTypeId: string;
  let actorId: string;
  let roleId: string;

  beforeAll(async () => {
    admin = await UserFaker.create({ role: Roles.ADMIN });
    token = getToken(admin);
    // Une ancienne permission persistée : le diagnostic ne change pas la liste
    // fermée des permissions aujourd'hui délégables par l'API.
    target = await UserFaker.create({
      additionalPermissions: [Permission.ComplianceRead],
    });
    await target.update({ gristApiKey: "fixture-ne-jamais-exposer" });
    a = await ApplicationFaker.create(admin);
    b = await ApplicationFaker.create(admin);
    const role = await prisma.roleType.create({
      data: {
        code: `DIAG_${randomUUID()}`,
        label: "Diagnostic SSI",
        permissions: {
          create: { ComplianceRead: true, ComplianceWrite: true },
        },
      },
    });
    roleId = role.id;
    actorTypeId = (
      await prisma.actorType.create({
        data: { label: `Diagnostic ${role.id}`, roleTypeId: role.id },
      })
    ).id;
    actorId = (
      await prisma.actor.create({
        data: {
          applicationId: a.id,
          email: target.email.toUpperCase(),
          actorTypeId,
        },
      })
    ).id;
  });

  const inspect = (userId = target.id, applicationId = a.id, auth = token) =>
    request(app().getHttpServer())
      .get("/permission-diagnostics")
      .query({ userId, applicationId })
      .set("Authorization", `Bearer ${auth}`);
  const decision = (data: PermissionDiagnosticDto, permission: Permission) =>
    data.permissions.find((row) => row.permission === permission)!;
  async function compareWithEngine(data: PermissionDiagnosticDto) {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: data.user.id },
      include: { organization: true, scopeOrganization: true },
    });
    const principal = { ...user, permissions: principalToPermissions(user) };
    expect(data.permissions.map((row) => row.permission).sort()).toEqual(
      Object.values(Permission).sort(),
    );
    for (const row of data.permissions) {
      expect(row.granted).toBe(
        !user.isBlocked &&
          (await app()
            .get(CheckPermissions)
            .can([row.permission], principal, data.application.id)),
      );
      if (row.granted) expect(row.sources.length).toBeGreaterThan(0);
    }
  }

  it("explique deux sources sur A, retire la source de A sur B et concorde avec le contrôle réel", async () => {
    const before = await prisma.user.findUniqueOrThrow({
      where: { id: target.id },
    });
    const first = (await inspect().expect(200)).body as PermissionDiagnosticDto;
    expect(first.context).toBe("account");
    expect(first.assignments).toEqual([
      expect.objectContaining({
        id: actorId,
        kind: "individual",
        actorType: expect.objectContaining({
          id: actorTypeId,
          role: expect.objectContaining({
            id: roleId,
            label: "Diagnostic SSI",
          }),
        }),
      }),
    ]);
    expect(
      decision(first, Permission.ComplianceRead)
        .sources.map((source) => source.kind)
        .sort(),
    ).toEqual(["actor-role", "individual-permission"]);
    expect(decision(first, Permission.ComplianceWrite)).toMatchObject({
      granted: true,
      scope: "application",
    });
    expect(decision(first, Permission.AppList).sources).toContainEqual(
      expect.objectContaining({ kind: "global-role" }),
    );
    expect(JSON.stringify(first)).not.toContain("fixture-ne-jamais-exposer");
    expect(Object.keys(first.user).sort()).toEqual([
      "email",
      "id",
      "isBlocked",
      "role",
      "scopeOrganizationPath",
      "type",
    ]);
    const second = (await inspect(target.id, b.id).expect(200))
      .body as PermissionDiagnosticDto;
    expect(second.assignments).toEqual([]);
    expect(decision(second, Permission.ComplianceRead).sources).toContainEqual(
      expect.objectContaining({ kind: "individual-permission" }),
    );
    expect(
      second.permissions
        .flatMap((row) => row.sources)
        .some((source) => source.actorId === actorId),
    ).toBe(false);
    expect(decision(second, Permission.ComplianceWrite).granted).toBe(false);
    await compareWithEngine(first);
    await compareWithEngine(second);
    // La vraie garde sur une route métier confirme aussi la différence A/B.
    for (const [applicationId, status] of [
      [a.id, 200],
      [b.id, 403],
    ] as const) {
      await request(app().getHttpServer())
        .post(`/applications/${applicationId}/compliances`)
        .set("Authorization", `Bearer ${getToken(target)}`)
        .send({ rgpd_has_aipd: true })
        .expect(status);
    }
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: target.id } }),
    ).toEqual(before);
  });

  it("retient les groupes ancêtres et les rôles multiples, sans confondre des préfixes voisins", async () => {
    const prefix = `/DIAG_${randomUUID()}`;
    const ancestor = await OrganizationFaker.create({ path: `${prefix}/SG` });
    const own = await OrganizationFaker.create({ path: `${prefix}/sg/BUREAU` });
    const neighbor = await OrganizationFaker.create({ path: `${prefix}/S` });
    const user = await UserFaker.create();
    await user.update({ organization: { connect: { id: own.id } } });
    const group = await prisma.actor.create({
      data: {
        applicationId: a.id,
        isGroup: true,
        organizationId: ancestor.id,
        actorTypeId,
      },
    });
    const wrong = await prisma.actor.create({
      data: {
        applicationId: a.id,
        isGroup: true,
        organizationId: neighbor.id,
        actorTypeId,
      },
    });
    const untyped = await prisma.actor.create({
      data: { applicationId: a.id, email: user.email },
    });
    const secondRole = await prisma.roleType.create({
      data: {
        code: `DIAG_${randomUUID()}`,
        label: "Hébergement",
        permissions: { create: { HostingRead: true } },
      },
    });
    const secondType = await prisma.actorType.create({
      data: { label: `Diagnostic ${secondRole.id}`, roleTypeId: secondRole.id },
    });
    const individual = await prisma.actor.create({
      data: {
        applicationId: a.id,
        email: user.email,
        actorTypeId: secondType.id,
      },
    });
    const data = (await inspect(user.id).expect(200))
      .body as PermissionDiagnosticDto;
    expect(data.assignments.map((actor) => actor.id).sort()).toEqual(
      [group.id, untyped.id, individual.id].sort(),
    );
    expect(
      data.assignments.find((actor) => actor.id === group.id),
    ).toMatchObject({ kind: "group", organizationPath: ancestor.path });
    expect(
      data.assignments.find((actor) => actor.id === untyped.id)?.actorType,
    ).toBeNull();
    expect(data.assignments.some((actor) => actor.id === wrong.id)).toBe(false);
    expect(decision(data, Permission.HostingRead).sources).toContainEqual(
      expect.objectContaining({ roleTypeId: secondRole.id }),
    );
    expect(decision(data, Permission.ComplianceWrite).sources).toContainEqual(
      expect.objectContaining({ actorId: group.id }),
    );
    expect(data.defaultActorType).toBeNull();
    await compareWithEngine(data);
  });

  it("explique la projection du rôle dans le périmètre et la retire hors périmètre", async () => {
    const organization = await OrganizationFaker.create();
    const user = await UserFaker.create({ role: Roles.READER });
    await user.update({
      scopeOrganization: { connect: { id: organization.id } },
    });
    await prisma.actor.create({
      data: { applicationId: a.id, organizationId: organization.id },
    });
    const data = (await inspect(user.id).expect(200))
      .body as PermissionDiagnosticDto;
    expect(data.user.scopeOrganizationPath).toBe(organization.path);
    expect(decision(data, Permission.ComplianceRead).sources).toContainEqual(
      expect.objectContaining({ kind: "role-projection" }),
    );
    const outside = (await inspect(user.id, b.id).expect(200))
      .body as PermissionDiagnosticDto;
    expect(
      outside.permissions
        .flatMap((row) => row.sources)
        .some((source) => source.kind === "role-projection"),
    ).toBe(false);
    await compareWithEngine(data);
    await compareWithEngine(outside);
  });

  it("aligne le diagnostic sur la recherche et la fiche pour un administrateur de périmètre", async () => {
    const organization = await OrganizationFaker.create();
    const scoped = await UserFaker.create({
      role: Roles.ADMIN,
      additionalPermissions: [Permission.AppRead],
    });
    await scoped.update({
      scopeOrganization: { connect: { id: organization.id } },
    });
    await prisma.actor.create({
      data: { applicationId: a.id, organizationId: organization.id },
    });
    const authorization = `Bearer ${getToken(scoped)}`;
    const list = await request(app().getHttpServer())
      .get("/applications")
      .query({ iq__isNull: true })
      .set("Authorization", authorization)
      .expect(200);
    expect(list.body.results.map(({ id }: { id: string }) => id)).toEqual([
      a.id,
    ]);

    for (const [applicationId, visible] of [
      [a.id, true],
      [b.id, false],
    ] as const) {
      await request(app().getHttpServer())
        .get(`/applications/${applicationId}`)
        .set("Authorization", authorization)
        .expect(visible ? 200 : 403);
      const data = (await inspect(scoped.id, applicationId).expect(200))
        .body as PermissionDiagnosticDto;
      expect(decision(data, Permission.AppRead).sources).toContainEqual(
        expect.objectContaining({ kind: "individual-permission" }),
      );
      expect(decision(data, Permission.AppRead).granted).toBe(visible);
      expect(data.applicationInScope).toBe(visible);
      expect(decision(data, Permission.AppList).granted).toBe(true);
      if (!visible)
        expect(
          data.permissions
            .filter((p) => p.scope === "application")
            .every((p) => !p.granted),
        ).toBe(true);
    }
  });

  it("ne compte pas les acteurs d'un bot et indique le blocage d'un compte", async () => {
    const bot = await UserFaker.create({ role: Roles.READER });
    await bot.update({ type: UserType.bot });
    await prisma.actor.create({
      data: { applicationId: a.id, email: bot.email, actorTypeId },
    });
    const machine = (await inspect(bot.id).expect(200))
      .body as PermissionDiagnosticDto;
    expect(machine.assignments).toEqual([]);
    expect(machine.defaultActorType).toBeNull();
    expect(decision(machine, Permission.ComplianceWrite).granted).toBe(false);
    await compareWithEngine(machine);
    const blocked = await UserFaker.create({ role: Roles.ADMIN });
    await blocked.update({ isBlocked: true });
    const data = (await inspect(blocked.id).expect(200))
      .body as PermissionDiagnosticDto;
    expect(data.user.isBlocked).toBe(true);
    expect(data.permissions.every((row) => !row.granted)).toBe(true);
    expect(decision(data, Permission.GlobalAdminManage).sources).toHaveLength(
      1,
    );
    await request(app().getHttpServer())
      .get(`/applications/${a.id}`)
      .set("Authorization", `Bearer ${getToken(blocked)}`)
      .expect(403);
  });

  it("refuse les comptes non habilités, y compris les administrateurs de périmètre", async () => {
    for (const role of [
      Roles.VISITOR,
      Roles.READER,
      Roles.CONTRIBUTOR,
      Roles.ADMIN,
    ]) {
      const user = await UserFaker.create({ role });
      if (role === Roles.ADMIN)
        await user.update({
          scopeOrganization: {
            connect: { id: (await OrganizationFaker.create()).id },
          },
        });
      await inspect(user.id, a.id, getToken(user)).expect(403);
    }
    await request(app().getHttpServer())
      .get("/permission-diagnostics")
      .query({ userId: target.id, applicationId: a.id })
      .expect(401);
  });

  it("valide les identifiants, les ressources et n'expose aucune route d'écriture", async () => {
    await inspect(randomUUID()).expect(404);
    await inspect(target.id, randomUUID()).expect(404);
    await inspect("invalide").expect(400);
    await request(app().getHttpServer())
      .get("/permission-diagnostics")
      .query({ userId: target.id, applicationId: a.id, role: "ADMIN" })
      .set("Authorization", `Bearer ${token}`)
      .expect(400);
    for (const method of ["post", "patch", "delete"] as const) {
      await request(app().getHttpServer())
        [method]("/permission-diagnostics")
        .set("Authorization", `Bearer ${token}`)
        .send({ userId: target.id, applicationId: a.id })
        .expect(404);
    }
  });
});
