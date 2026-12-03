import { Roles } from "@prisma/client";
import request from "supertest";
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
});
