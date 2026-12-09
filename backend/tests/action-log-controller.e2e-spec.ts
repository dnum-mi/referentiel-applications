import type { ActionLog } from "@prisma/client";
import type { UserFakerReturnType } from "./fakers/user.faker";
import { randomUUID } from "node:crypto";
import { Roles } from "@prisma/client";
import request from "supertest";
import { OrganizationFaker } from "./fakers/organization.faker";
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

describe("GET /action-logs — consultation et filtres du journal d'audit (#2061, #2228)", () => {
  const app = setupTestSuite();

  let globalAdmin: UserFakerReturnType;
  let dualAdmin: UserFakerReturnType;
  let scopedAdmin: UserFakerReturnType;
  let contributor: UserFakerReturnType;
  let reader: UserFakerReturnType;
  let visitorTargetA: UserFakerReturnType;
  let visitorTargetB: UserFakerReturnType;
  let similarEmailUser: UserFakerReturnType;

  let GLOBAL_ADMIN_TOKEN: string;
  let SCOPED_ADMIN_TOKEN: string;
  let CONTRIBUTOR_TOKEN: string;
  let READER_TOKEN: string;
  let VISITOR_TOKEN: string;

  const suitePrefix = `/e2e-audit-2228/${randomUUID()}`;
  const t0 = new Date("2026-06-10T08:00:00.000Z");
  const t1 = new Date("2026-06-10T09:00:00.000Z");
  const t2 = new Date("2026-06-10T10:00:00.000Z");
  const t3 = new Date("2026-06-10T11:00:00.000Z");
  const t4 = new Date("2026-06-10T12:00:00.000Z");
  const t5 = new Date("2026-06-10T13:00:00.000Z");

  let directGlobalPostId: string;
  let directDualPatchId: string;
  let globalAsTargetAPatchId: string;
  let globalAsTargetBDeleteId: string;
  let globalAsDualPutId: string;
  let dualAsTargetAPostId: string;

  beforeAll(async () => {
    const prisma = getPrismaClient();
    const suffix = randomUUID();
    const scopeOrg = await OrganizationFaker.create({
      path: `E2E/ACTIONLOG/SCOPE-${suffix}`,
    });

    globalAdmin = await UserFaker.create({
      email: `admin-2228-${suffix}@example.test`,
      role: Roles.ADMIN,
    });
    dualAdmin = await UserFaker.create({
      email: `dual-2228-${suffix}@example.test`,
      role: Roles.ADMIN,
    });
    scopedAdmin = await UserFaker.create({
      email: `scoped-admin-2228-${suffix}@example.test`,
      role: Roles.ADMIN,
    });
    await scopedAdmin.update({
      scopeOrganization: { connect: { id: scopeOrg.id } },
    });

    contributor = await UserFaker.create({ role: Roles.CONTRIBUTOR });
    reader = await UserFaker.create({ role: Roles.READER });
    visitorTargetA = await UserFaker.create({
      email: `cible-a-${suffix}@example.test`,
      role: Roles.VISITOR,
    });
    visitorTargetB = await UserFaker.create({
      email: `cible-b-${suffix}@example.test`,
      role: Roles.VISITOR,
    });
    // Vérifie que `userEmail` fait une égalité insensible à la casse (pas un `contains` qui confondrait deux comptes suffixes).
    similarEmailUser = await UserFaker.create({
      email: `prefix-cible-a-${suffix}@example.test`,
      role: Roles.VISITOR,
    });

    GLOBAL_ADMIN_TOKEN = await getToken(globalAdmin);
    SCOPED_ADMIN_TOKEN = await getToken(scopedAdmin);
    CONTRIBUTOR_TOKEN = await getToken(contributor);
    READER_TOKEN = await getToken(reader);
    VISITOR_TOKEN = await getToken(visitorTargetA);

    const created = await Promise.all([
      prisma.actionLog.create({
        data: {
          createdAt: t0,
          method: "POST",
          path: `${suitePrefix}/applications`,
          statusCode: 201,
          userId: globalAdmin.id,
          impersonatorId: null,
        },
      }),
      prisma.actionLog.create({
        data: {
          createdAt: t1,
          method: "PATCH",
          path: `${suitePrefix}/users/me`,
          statusCode: 200,
          userId: dualAdmin.id,
          impersonatorId: null,
        },
      }),
      prisma.actionLog.create({
        data: {
          createdAt: t2,
          method: "PATCH",
          path: `${suitePrefix}/applications/a`,
          statusCode: 200,
          userId: visitorTargetA.id,
          impersonatorId: globalAdmin.id,
        },
      }),
      prisma.actionLog.create({
        data: {
          createdAt: t3,
          method: "DELETE",
          path: `${suitePrefix}/applications/b`,
          statusCode: 204,
          userId: visitorTargetB.id,
          impersonatorId: globalAdmin.id,
        },
      }),
      prisma.actionLog.create({
        data: {
          createdAt: t4,
          method: "PUT",
          path: `${suitePrefix}/applications/c`,
          statusCode: 200,
          userId: dualAdmin.id,
          impersonatorId: globalAdmin.id,
        },
      }),
      prisma.actionLog.create({
        data: {
          createdAt: t5,
          method: "POST",
          path: `${suitePrefix}/reports`,
          statusCode: 201,
          userId: visitorTargetA.id,
          impersonatorId: dualAdmin.id,
        },
      }),
      prisma.actionLog.create({
        data: {
          createdAt: t2,
          method: "PATCH",
          path: `${suitePrefix}/applications/similar`,
          statusCode: 200,
          userId: similarEmailUser.id,
          impersonatorId: null,
        },
      }),
    ]);

    directGlobalPostId = created[0].id;
    directDualPatchId = created[1].id;
    globalAsTargetAPatchId = created[2].id;
    globalAsTargetBDeleteId = created[3].id;
    globalAsDualPutId = created[4].id;
    dualAsTargetAPostId = created[5].id;
  });

  describe("contrôle d'accès GlobalAdminManage", () => {
    it.each([
      ["visiteur", () => VISITOR_TOKEN],
      ["lecteur", () => READER_TOKEN],
      ["contributeur", () => CONTRIBUTOR_TOKEN],
      ["administrateur local (périmètre)", () => SCOPED_ADMIN_TOKEN],
    ])("refuse l'accès à un %s (403)", async (_label, tokenProvider) => {
      await request(app().getHttpServer())
        .get("/action-logs")
        .set("Authorization", `Bearer ${tokenProvider()}`)
        .expect(403);
    });

    it("autorise l'administrateur global (200)", async () => {
      const res = await request(app().getHttpServer())
        .get("/action-logs")
        .query({ search: suitePrefix })
        .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
        .expect(200);

      expect(res.body.total).toBe(7);
    });
  });

  it("distingue une action directe sans impersonation d'une action enregistrée sous impersonation", async () => {
    await request(app().getHttpServer())
      .patch("/users/me")
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .set(IMPERSONATE_HEADER, visitorTargetA.id)
      .send({ emailNotificationsEnabled: false })
      .expect(200);

    const written = await waitForActionLog({
      userId: visitorTargetA.id,
      impersonatorId: globalAdmin.id,
      path: "/users/me",
    });
    expect(written).not.toBeNull();

    const impersonatedResponse = await request(app().getHttpServer())
      .get("/action-logs")
      .query({
        userEmail: visitorTargetA.email,
        impersonatorEmail: globalAdmin.email,
        createdAtGte: written!.createdAt.toISOString(),
        createdAtLte: written!.createdAt.toISOString(),
      })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    const impersonatedEntry = impersonatedResponse.body.results.find(
      (log: { id: string }) => log.id === written!.id,
    );
    expect(impersonatedEntry).toBeDefined();
    expect(impersonatedEntry.user).toMatchObject({
      id: visitorTargetA.id,
      email: visitorTargetA.email,
    });
    expect(impersonatedEntry.impersonator).toMatchObject({
      id: globalAdmin.id,
      email: globalAdmin.email,
    });

    const directResponse = await request(app().getHttpServer())
      .get("/action-logs")
      .query({ search: `${suitePrefix}/applications`, method: "POST" })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    expect(directResponse.body.total).toBe(1);
    expect(directResponse.body.results[0]).toMatchObject({
      id: directGlobalPostId,
      user: { id: globalAdmin.id, email: globalAdmin.email },
      impersonator: null,
      impersonatorId: null,
    });
  });

  it("produit l'intersection exacte cible X ET administrateur Y sur deux cibles d'un même administrateur, avec pagination cohérente", async () => {
    // Toutes les actions faites sous impersonation par globalAdmin dans le jeu de la suite : cible A, cible B et dualAdmin.
    const allByGlobalAdmin = await request(app().getHttpServer())
      .get("/action-logs")
      .query({
        search: suitePrefix,
        impersonatorEmail: globalAdmin.email.toUpperCase(),
      })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    expect(allByGlobalAdmin.body.total).toBe(3);
    expect(
      allByGlobalAdmin.body.results.map((l: { id: string }) => l.id),
    ).toEqual([
      globalAsDualPutId,
      globalAsTargetBDeleteId,
      globalAsTargetAPatchId,
    ]);

    // Pagination sur le même ensemble filtré (pageSize=2 -> page 0 : 2 lignes, page 1 : 1 ligne, total=3 partout).
    const page0 = await request(app().getHttpServer())
      .get("/action-logs")
      .query({
        search: suitePrefix,
        impersonatorEmail: globalAdmin.email,
        page: 0,
        pageSize: 2,
      })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);
    expect(page0.body.total).toBe(3);
    expect(page0.body.results).toHaveLength(2);

    const page1 = await request(app().getHttpServer())
      .get("/action-logs")
      .query({
        search: suitePrefix,
        impersonatorEmail: globalAdmin.email,
        page: 1,
        pageSize: 2,
      })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);
    expect(page1.body.total).toBe(3);
    expect(page1.body.results.map((l: { id: string }) => l.id)).toEqual([
      globalAsTargetAPatchId,
    ]);

    // Intersection cible A ET administrateur globalAdmin : exclut cible B (même admin) ET cible A sous dualAdmin, ainsi que prefix-cible-a.
    const intersection = await request(app().getHttpServer())
      .get("/action-logs")
      .query({
        search: suitePrefix,
        userEmail: visitorTargetA.email.toUpperCase(),
        impersonatorEmail: globalAdmin.email,
      })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    expect(intersection.body.total).toBe(1);
    expect(intersection.body.results.map((l: { id: string }) => l.id)).toEqual([
      globalAsTargetAPatchId,
    ]);
  });

  it("distingue le rôle cible et le rôle administrateur réel pour une personne exerçant les deux", async () => {
    // dualAdmin comme identité effective : son action directe (t1) + l'action où globalAdmin l'impersonne (t4), mais PAS t5 où dualAdmin est impersonator.
    const asEffectiveUser = await request(app().getHttpServer())
      .get("/action-logs")
      .query({
        search: suitePrefix,
        userEmail: dualAdmin.email,
      })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    expect(asEffectiveUser.body.total).toBe(2);
    expect(
      asEffectiveUser.body.results.map((l: { id: string }) => l.id),
    ).toEqual([globalAsDualPutId, directDualPatchId]);

    // En combinant `impersonatedOnly=true`, seule l'action où dualAdmin a été impersonné subsiste.
    const asImpersonatedTargetOnly = await request(app().getHttpServer())
      .get("/action-logs")
      .query({
        search: suitePrefix,
        userEmail: dualAdmin.email,
        impersonatedOnly: "true",
      })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    expect(asImpersonatedTargetOnly.body.total).toBe(1);
    expect(
      asImpersonatedTargetOnly.body.results.map((l: { id: string }) => l.id),
    ).toEqual([globalAsDualPutId]);

    // `impersonatedOnly=false` conserve actions directes et impersonnées.
    const withDirectAllowed = await request(app().getHttpServer())
      .get("/action-logs")
      .query({
        search: suitePrefix,
        userEmail: dualAdmin.email,
        impersonatedOnly: "false",
      })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    expect(withDirectAllowed.body.total).toBe(2);

    // dualAdmin comme administrateur réel : uniquement t5 où dualAdmin impersonne visitorTargetA.
    const asRealImpersonator = await request(app().getHttpServer())
      .get("/action-logs")
      .query({
        search: suitePrefix,
        impersonatorEmail: dualAdmin.email,
      })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    expect(asRealImpersonator.body.total).toBe(1);
    expect(
      asRealImpersonator.body.results.map((l: { id: string }) => l.id),
    ).toEqual([dualAsTargetAPostId]);
  });

  it("combine méthode HTTP, bornes temporelles inclusives et restitue un résultat vide hors critères", async () => {
    // Bornes exactes [t1, t2] avec method=PATCH -> t1 (directDualPatchId) et les deux PATCH à t2 (globalAsTargetAPatchId + similarEmailUser).
    const patchInWindow = await request(app().getHttpServer())
      .get("/action-logs")
      .query({
        search: suitePrefix,
        method: "PATCH",
        createdAtGte: t1.toISOString(),
        createdAtLte: t2.toISOString(),
      })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    expect(patchInWindow.body.total).toBe(3);
    expect(patchInWindow.body.results.map((l: { id: string }) => l.id)).toEqual(
      expect.arrayContaining([directDualPatchId, globalAsTargetAPatchId]),
    );

    // Exclusion à 1 ms hors borne : ]t2 + 1ms, t5] en PATCH -> aucun résultat.
    const emptyAfterBound = await request(app().getHttpServer())
      .get("/action-logs")
      .query({
        search: suitePrefix,
        method: "PATCH",
        createdAtGte: new Date(t2.getTime() + 1).toISOString(),
        createdAtLte: t5.toISOString(),
      })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(200);

    expect(emptyAfterBound.body).toEqual({ results: [], total: 0 });
  });

  it("rejette les paramètres de filtre invalides (400)", async () => {
    await request(app().getHttpServer())
      .get("/action-logs")
      .query({ method: "GET" })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(400);

    await request(app().getHttpServer())
      .get("/action-logs")
      .query({ impersonatedOnly: "invalid" })
      .set("Authorization", `Bearer ${GLOBAL_ADMIN_TOKEN}`)
      .expect(400);
  });
});
