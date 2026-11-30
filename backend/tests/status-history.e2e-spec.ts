import request from "supertest";
import { ApplicationFaker } from "./fakers/application.faker";
import { UserFaker } from "./fakers/user.faker";
import { getPrismaClient } from "./fakers/prisma";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("Application status history", () => {
  const app = setupTestSuite();

  it("selects the new current status and restores the previous one after deletion", async () => {
    const owner = await UserFaker.create({ role: "ADMIN" });
    const application = await ApplicationFaker.create(owner);
    const path = `/applications/${application.id}/statuses`;
    const auth = `Bearer ${getToken(owner)}`;
    const prisma = getPrismaClient();
    const current = () =>
      prisma.application.findUniqueOrThrow({
        where: { id: application.id },
        select: { currentStatusId: true },
      });
    const { body: created } = await request(app().getHttpServer())
      .post(path)
      .set("Authorization", auth)
      .send({
        status: "in_production",
        statusDate: "2090-01-01",
        version: "2.0",
      })
      .expect(201);
    expect(await current()).toEqual({ currentStatusId: created.id });
    await request(app().getHttpServer())
      .delete(`${path}/${created.id}`)
      .set("Authorization", auth)
      .expect(204);
    expect(await current()).toEqual({
      currentStatusId: application.currentStatusId,
    });
    await request(app().getHttpServer())
      .delete(`${path}/${created.id}`)
      .set("Authorization", auth)
      .expect(204);
    const history = await request(app().getHttpServer())
      .get(path)
      .set("Authorization", auth)
      .expect(200);
    expect(history.body).toEqual([
      expect.objectContaining({ id: application.currentStatusId }),
    ]);
  });
});
