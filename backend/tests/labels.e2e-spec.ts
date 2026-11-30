import type { AsyncReturnType } from "src/utils/types.util";
import type { UserFakerReturnType } from "./fakers/user.faker";
import { Roles } from "@prisma/client";
import request from "supertest";
import { ActorTypeFaker } from "./fakers/actor-type.faker";
import { ActorFaker } from "./fakers/actor.faker";
import { ApplicationFaker } from "./fakers/application.faker";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";
import { LabelSourceFaker } from "./fakers/label-source.faker";

describe("Labels", () => {
  const app = setupTestSuite();
  let application: { id: string };
  let user: UserFakerReturnType;

  beforeAll(async () => {
    user = await UserFaker.create({ role: Roles.CONTRIBUTOR });
    application = await ApplicationFaker.create(user);
  });

  it("/GET applications/:applicationId/labels", async () => {
    const TOKEN = await getToken(user);
    await request(app().getHttpServer())
      .get(`/applications/${application.id}/labels`)
      .set("Authorization", `Bearer ${TOKEN}`)
      .expect(200);
  });

  it("/POST applications/:applicationId/labels", async () => {
    const TOKEN = await getToken(user);
    const labelSource = await LabelSourceFaker.create();
    const created = await request(app().getHttpServer())
      .post(`/applications/${application.id}/labels`)
      .send({
        labelSourceId: labelSource.id,
        value: "Test Application",
      })
      .set("Authorization", `Bearer ${TOKEN}`)
      .expect(201);
    const renamed = await request(app().getHttpServer())
      .patch(`/applications/${application.id}/labels/${created.body.id}`)
      .set("Authorization", `Bearer ${TOKEN}`)
      .send({ value: "Nom sans source" })
      .expect(200);
    expect(renamed.body).toMatchObject({
      value: "Nom sans source",
      labelSourceId: null,
      labelSource: null,
    });
  });
});

describe("application guard", () => {
  const app = setupTestSuite();
  let appOwner: UserFakerReturnType;
  let appActor: UserFakerReturnType;
  let TOKEN: string;
  let actorType: AsyncReturnType<typeof ActorTypeFaker.create>;
  let actor: AsyncReturnType<typeof ActorFaker.link>;

  beforeAll(async () => {
    actorType = await ActorTypeFaker.create(["AppRead"]);
    appOwner = await UserFaker.create();
    appActor = await UserFaker.create();
    TOKEN = await getToken(appActor);
  });

  afterAll(async () => {
    await actor.delete();
    await actorType.delete();
  });

  it("permissions testing", async () => {
    // read and write labels are parts of AppRead and AppWrite permissions
    const application = await ApplicationFaker.create(appOwner);
    actor = await ActorFaker.link({
      userEmail: appActor.email,
      actorTypeId: actorType.id,
      applicationId: application.id,
    });

    // Get labels sources
    const labelSources = await request(app().getHttpServer())
      .get("/label-sources")
      .set("Authorization", `Bearer ${TOKEN}`)
      .expect(200);

    const labelSourceId = labelSources.body.results[0].id;

    // Should fail because the user does not have the write permission
    await request(app().getHttpServer())
      .post(`/applications/${application.id}/labels`)
      .send({
        labelSourceId,
        value: "Test Label",
      })
      .set("Authorization", `Bearer ${TOKEN}`)
      .expect(403);

    // Should succeed after granting the write permission
    await actorType.update(["AppWrite"]);

    // Create a label
    const label = await request(app().getHttpServer())
      .post(`/applications/${application.id}/labels`)
      .send({
        labelSourceId,
        value: "Test Label",
      })
      .set("Authorization", `Bearer ${TOKEN}`)
      .expect(201);
    const labelId = label.body.id;
    expect(labelId).toBeDefined();

    // remove all permission
    await actorType.update([], { reset: true });

    // Should succeed to list labels because AppRead is granted to all authenticated users
    await request(app().getHttpServer())
      .get(`/applications/${application.id}/labels`)
      .set("Authorization", `Bearer ${TOKEN}`)
      .expect(200);

    // Add read permission (already granted globally, but keep for explicitness)
    await actorType.update(["AppRead"]);

    // Should succeed to list labels
    await request(app().getHttpServer())
      .get(`/applications/${application.id}/labels`)
      .set("Authorization", `Bearer ${TOKEN}`)
      .expect(200);

    // should fail on write permission
    await request(app().getHttpServer())
      .patch(`/applications/${application.id}/labels/${labelId}`)
      .send({
        value: "Updated Label",
      })
      .set("Authorization", `Bearer ${TOKEN}`)
      .expect(403);

    await request(app().getHttpServer())
      .delete(`/applications/${application.id}/labels/${labelId}`)
      .set("Authorization", `Bearer ${TOKEN}`)
      .expect(403);

    // Add write permission again
    await actorType.update(["AppWrite"]);

    // // Should succeed to update the label
    await request(app().getHttpServer())
      .patch(`/applications/${application.id}/labels/${labelId}`)
      .send({
        value: "Updated Label",
        labelSourceId,
      })
      .set("Authorization", `Bearer ${TOKEN}`)
      .expect(200);

    // Should succeed to delete the label
    await request(app().getHttpServer())
      .delete(`/applications/${application.id}/labels/${labelId}`)
      .set("Authorization", `Bearer ${TOKEN}`)
      .expect(204);
  });
});
