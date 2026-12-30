import type { ActionLog } from "@prisma/client";
import type { UserFakerReturnType } from "./fakers/user.faker";
import { Permission, Roles } from "@prisma/client";
import request from "supertest";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

const IMPERSONATE_HEADER = "x-impersonate-user-id";

/** L'écriture du log est asynchrone (fire-and-forget) : on poll jusqu'à 2 s. */
async function waitForActionLog(
  where: Record<string, unknown>,
): Promise<ActionLog | null> {
  const prisma = getPrismaClient();
  for (let attempt = 0; attempt < 20; attempt++) {
    const log = await prisma.actionLog.findFirst({
      where,
      orderBy: { createdAt: "desc" },
    });
    if (log) return log;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
}

describe("ActionLog — middleware de traçabilité (#2224)", () => {
  const app = setupTestSuite();

  let contributor: UserFakerReturnType;
  let admin: UserFakerReturnType;
  let target: UserFakerReturnType;
  let visitor: UserFakerReturnType;
  let CONTRIBUTOR_TOKEN: string;
  let ADMIN_TOKEN: string;
  let VISITOR_TOKEN: string;

  beforeAll(async () => {
    contributor = await UserFaker.create({ role: Roles.CONTRIBUTOR });
    admin = await UserFaker.create({ role: Roles.ADMIN });
    target = await UserFaker.create({ role: Roles.VISITOR });
    visitor = await UserFaker.create({ role: Roles.VISITOR });
    CONTRIBUTOR_TOKEN = await getToken(contributor);
    ADMIN_TOKEN = await getToken(admin);
    VISITOR_TOKEN = await getToken(visitor);
  });

  it("journalise une requête mutante avec l'identité effective", async () => {
    await request(app().getHttpServer())
      .post("/organizations")
      .set("Authorization", `Bearer ${ADMIN_TOKEN}`)
      .send({ path: `E2E/ACTIONLOG/${Date.now()}` })
      .expect(201);

    const log = await waitForActionLog({
      userId: admin.id,
      method: "POST",
      path: "/organizations",
    });
    expect(log).not.toBeNull();
    expect(log).toMatchObject({
      statusCode: 201,
      accessRole: null,
      accessPermission: null,
      accessScope: null,
    });
    expect(log!.impersonatorId).toBeNull();
    expect(log!.impersonationLogId).toBeNull();
  });

  it("ne journalise pas les lectures ordinaires du catalogue", async () => {
    await request(app().getHttpServer())
      .get("/organizations")
      .set("Authorization", `Bearer ${CONTRIBUTOR_TOKEN}`)
      .expect(200);

    // Laisse le temps à un éventuel log fautif d'être écrit.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const prisma = getPrismaClient();
    const getLogs = await prisma.actionLog.count({
      where: { userId: contributor.id, method: "GET" },
    });
    expect(getLogs).toBe(0);
  });

  it("conserve le rôle et le périmètre effectifs de la consultation, même après modification des droits", async () => {
    const reader = await UserFaker.create({
      role: Roles.READER,
      additionalPermissions: [Permission.TechnologyList],
    });
    const path = "/technologies/end-of-life";
    const scopePath = `/DIRECTION/${reader.id}`;
    await reader.update({ scopeOrganization: { create: { path: scopePath } } });
    await request(app().getHttpServer())
      .get(path)
      .query({ search: "recherche confidentielle", status: "all" })
      .set("Authorization", `Bearer ${getToken(reader)}`)
      .expect(200);
    await reader.update({
      role: Roles.ADMIN,
      scopeOrganization: { disconnect: true },
      additionalPermissions: [],
    });

    const log = await waitForActionLog({
      userId: reader.id,
      method: "GET",
      path,
    });
    expect(log).toMatchObject({
      statusCode: 200,
      createdAt: expect.any(Date),
      accessRole: Roles.READER,
      accessPermission: Permission.TechnologyList,
      accessScope: scopePath,
    });
    const response = await request(app().getHttpServer())
      .get("/action-logs")
      .query({ search: reader.email })
      .set("Authorization", `Bearer ${ADMIN_TOKEN}`)
      .expect(200);
    expect(response.body.total).toBe(1);
    expect(response.body.results[0]).toMatchObject({
      user: { id: reader.id, email: reader.email },
      accessRole: Roles.READER,
      accessPermission: Permission.TechnologyList,
      accessScope: scopePath,
    });
    expect(response.body.results[0].user).not.toHaveProperty(
      "additionalPermissions",
    );
  });

  it("journalise l’export global et le refus d’accès à la vue", async () => {
    const path = "/technologies/end-of-life";
    await request(app().getHttpServer())
      .get(`${path}/export`)
      .query({ search: admin.id })
      .set("Authorization", `Bearer ${ADMIN_TOKEN}`)
      .expect(200);
    expect(
      await waitForActionLog({
        userId: admin.id,
        method: "GET",
        path: `${path}/export`,
      }),
    ).toMatchObject({
      statusCode: 200,
      accessRole: Roles.ADMIN,
      accessPermission: null,
      accessScope: null,
    });

    await request(app().getHttpServer())
      .get(path)
      .set("Authorization", `Bearer ${VISITOR_TOKEN}`)
      .expect(403);
    expect(
      await waitForActionLog({ userId: visitor.id, method: "GET", path }),
    ).toMatchObject({
      statusCode: 403,
      accessRole: Roles.VISITOR,
      accessPermission: null,
    });
  });

  it("conserve le périmètre et les deux identités sous impersonation", async () => {
    const reader = await UserFaker.create({
      role: Roles.READER,
      additionalPermissions: [Permission.TechnologyList],
    });
    const scopePath = `/DIRECTION/${reader.id}`;
    await reader.update({ scopeOrganization: { create: { path: scopePath } } });
    await request(app().getHttpServer())
      .get("/technologies/end-of-life")
      .set("Authorization", `Bearer ${ADMIN_TOKEN}`)
      .set(IMPERSONATE_HEADER, reader.id)
      .expect(200);
    expect(
      await waitForActionLog({ userId: reader.id, method: "GET" }),
    ).toMatchObject({
      impersonatorId: admin.id,
      accessRole: Roles.READER,
      accessPermission: Permission.TechnologyList,
      accessScope: scopePath,
    });
  });

  it("journalise les refus avec leur code de statut", async () => {
    await request(app().getHttpServer())
      .post("/organizations")
      .set("Authorization", `Bearer ${VISITOR_TOKEN}`)
      .send({ path: "E2E/ACTIONLOG/REFUSE" })
      .expect(403);

    const log = await waitForActionLog({
      userId: visitor.id,
      method: "POST",
      path: "/organizations",
    });
    expect(log).not.toBeNull();
    expect(log!.statusCode).toBe(403);
  });

  it("attribue les actions sous impersonation à l'admin réel et les rattache à la session", async () => {
    // Ouvre une session d'impersonation (crée l'ImpersonationLog).
    await request(app().getHttpServer())
      .post(`/users/${target.id}/impersonate`)
      .set("Authorization", `Bearer ${ADMIN_TOKEN}`)
      .expect(200);

    const prisma = getPrismaClient();
    const session = await prisma.impersonationLog.findFirst({
      where: { adminId: admin.id, targetId: target.id, endedAt: null },
      orderBy: { startedAt: "desc" },
    });
    expect(session).not.toBeNull();

    // Action mutante effectuée SOUS l'identité de la cible (header posé).
    await request(app().getHttpServer())
      .patch("/users/me")
      .set("Authorization", `Bearer ${ADMIN_TOKEN}`)
      .set(IMPERSONATE_HEADER, target.id)
      .send({ emailNotificationsEnabled: false })
      .expect(200);

    const log = await waitForActionLog({
      userId: target.id,
      impersonatorId: admin.id,
      method: "PATCH",
    });
    expect(log).not.toBeNull();
    expect(log!.path).toBe("/users/me");
    expect(log!.impersonationLogId).toBe(session!.id);
  });
});
