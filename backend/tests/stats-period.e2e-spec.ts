import { Roles } from "@prisma/client";
import request from "supertest";
import { ApplicationFaker } from "./fakers/application.faker";
import { OrganizationFaker } from "./fakers/organization.faker";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("Statistiques IQ — bornes de période facultatives", () => {
  const app = setupTestSuite();
  let token: string;

  beforeAll(async () => {
    token = await getToken(await UserFaker.create({ role: Roles.ADMIN }));
  });

  it.each([
    { from: "" },
    { to: "" },
    { from: "", to: "" },
    { from: " ", to: " " },
  ])(
    "applique les dates par défaut pour %j au lieu de renvoyer 500",
    async (query) => {
      const response = await request(app().getHttpServer())
        .get("/stats/iq-avg/period")
        .query({ ...query, groupBy: "month" })
        .set("Authorization", `Bearer ${token}`)
        .expect(200);
      expect(Array.isArray(response.body)).toBe(true);
    },
  );

  it.each([
    { from: "2026-02-30" },
    { to: "invalide" },
    { from: ["2026-01-01", "2026-02-01"] },
  ])("renvoie une erreur de validation pour %j", async (query) => {
    await request(app().getHttpServer())
      .get("/stats/iq-avg/period")
      .query(query)
      .set("Authorization", `Bearer ${token}`)
      .expect(400);
  });

  it("limite les compteurs du portefeuille et l’IQ aux applications du périmètre", async () => {
    const prisma = getPrismaClient();
    const path = `E2E/STATS/${Date.now()}`;
    const scope = await OrganizationFaker.create({ path });
    const admin = await UserFaker.create({ role: Roles.ADMIN });
    await admin.update({ scopeOrganization: { connect: { id: scope.id } } });
    const scopedToken = await getToken(admin);

    for (const [suffix, quality] of [
      ["/enfant", 70],
      ["-voisin", 10],
    ] as const) {
      const org = await OrganizationFaker.create({ path: path + suffix });
      const application = await ApplicationFaker.create(admin);
      await prisma.application.update({
        where: { id: application.id },
        data: {
          quality,
          actors: { create: { organizationId: org.id } },
          hostings: { create: { label: suffix } },
          compliance: { create: {} },
        },
      });
    }

    // Cette application n'est liée au périmètre que par sa direction métier.
    const byDivision = await ApplicationFaker.create(admin);
    await prisma.application.update({
      where: { id: byDivision.id },
      data: {
        quality: 60,
        businessDivisions: {
          create: {
            label: path,
            organizations: { connect: { id: scope.id } },
          },
        },
        actors: { create: { email: admin.email } },
        hostings: { create: { label: "Direction" } },
        compliance: { create: {} },
      },
    });

    for (const endpoint of ["actors", "hostings", "compliances"]) {
      const getCount = (bearer: string) =>
        request(app().getHttpServer())
          .get(`/${endpoint}/count`)
          .set("Authorization", `Bearer ${bearer}`)
          .expect(200);
      expect((await getCount(scopedToken)).text).toBe("2");
      expect(Number((await getCount(token)).text)).toBeGreaterThanOrEqual(3);
    }

    const { body } = await request(app().getHttpServer())
      .get("/stats/iq-avg/period")
      .query({ groupBy: "day" })
      .set("Authorization", `Bearer ${scopedToken}`)
      .expect(200);
    expect(body).toEqual([
      { label: expect.any(String), moyenne: 65, min: 65, max: 65, count: 1 },
    ]);
  });
});
