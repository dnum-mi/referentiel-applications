import { Permission, Roles } from "@prisma/client";
import request from "supertest";
import { EmailService } from "src/email/email.service";
import { ActorTypeFaker } from "./fakers/actor-type.faker";
import { OrganizationFaker } from "./fakers/organization.faker";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("US-14 — périmètre des cibles figées des campagnes qualité", () => {
  const app = setupTestSuite();
  const api = () => request(app().getHttpServer());
  const prisma = getPrismaClient();
  const root = "/quality-campaigns";
  const key = `us14-quality-${Date.now()}`;
  let scoped: string;
  let global: string;
  let campaignId: string;
  let visibleId: string;
  const path = () => `${root}/${campaignId}`;
  const impact = {
    targetCount: 1,
    averageIqAtStart: 50,
    averageIqCurrent: 70,
    averageDelta: 20,
  };

  beforeAll(async () => {
    const manager = () =>
      UserFaker.create({
        role: Roles.ADMIN,
        additionalPermissions: [Permission.QualityCampaignManage],
      });
    const creator = await manager();
    const admin = await manager();
    const parent = await OrganizationFaker.create({ path: key });
    const child = await OrganizationFaker.create({ path: `${key}/Service` });
    await admin.update({ scopeOrganization: { connect: { id: parent.id } } });
    scoped = `Bearer ${getToken(admin)}`;
    global = `Bearer ${getToken(creator)}`;

    const actorType = await ActorTypeFaker.create();
    const visible = await prisma.application.create({
      data: {
        label: "Z visible",
        description: key,
        quality: 70,
        actors: {
          create: {
            actorTypeId: actorType.id,
            organizationId: child.id,
            email: `${key}@example.test`,
          },
        },
      },
    });
    visibleId = visible.id;
    const hidden = await prisma.application.create({
      data: { label: "A hors périmètre", description: key, quality: 10 },
    });
    const campaign = await prisma.qualityCampaign.create({
      data: {
        name: key,
        filters: {},
        createdById: creator.id,
        status: "done",
        startDate: new Date(),
        sentAt: new Date(),
        sponsorEmails: [`${key}-sponsor@example.test`],
        targets: {
          create: [
            { applicationId: visibleId, iqAtStart: 50 },
            { applicationId: hidden.id, iqAtStart: 90 },
          ],
        },
        actionLogs: {
          create: [{ applicationId: hidden.id, actionKey: "description" }],
        },
      },
    });
    campaignId = campaign.id;
  });

  it("limite les indicateurs de liste, de détail et de modification au périmètre du gestionnaire délégué", async () => {
    const list = await api()
      .get(root)
      .set("Authorization", scoped)
      .query({ sortBy: "targetCount", pageSize: 0 })
      .expect(200);
    expect(list.body.results.find(({ id }) => id === campaignId)).toMatchObject(
      impact,
    );
    const detail = await api()
      .get(path())
      .set("Authorization", scoped)
      .expect(200);
    expect(detail.body).toMatchObject(impact);
    const update = await api()
      .patch(path())
      .set("Authorization", scoped)
      .send({ message: "Bilan" })
      .expect(200);
    expect(update.body).toMatchObject(impact);
    const full = await api()
      .get(path())
      .set("Authorization", global)
      .expect(200);
    expect(full.body).toMatchObject({
      targetCount: 2,
      averageIqAtStart: 70,
      averageIqCurrent: 40,
      averageDelta: -30,
    });
  });

  it("filtre les cibles avant tri, calcul de progression et pagination", async () => {
    const targets = `${path()}/targets`;
    const list = await api()
      .get(targets)
      .set("Authorization", scoped)
      .query({ pageSize: 1, sortBy: "label" })
      .expect(200);
    expect(list.body).toEqual({
      total: 1,
      results: [
        {
          applicationId: visibleId,
          label: "Z visible",
          iqAtStart: 50,
          iqCurrent: 70,
          delta: 20,
        },
      ],
    });
    await api()
      .get(targets)
      .set("Authorization", scoped)
      .query({ progression: "stable_or_declining" })
      .expect(200, { total: 0, results: [] });
    const full = await api()
      .get(targets)
      .set("Authorization", global)
      .expect(200);
    expect(full.body.total).toBe(2);
  });

  it("limite aussi le bilan envoyé au sponsor et la réponse à l'expéditeur", async () => {
    const send = jest
      .spyOn(app().get(EmailService), "sendQualityCampaignSponsorReportEmail")
      .mockResolvedValue(null);
    try {
      const result = await api()
        .post(`${path()}/send-sponsor-report`)
        .set("Authorization", scoped)
        .expect(200);
      expect(result.body).toMatchObject(impact);
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({
          targets: [
            {
              applicationId: visibleId,
              applicationLabel: "Z visible",
              iqAtStart: 50,
              iqCurrent: 70,
              completedActions: [],
            },
          ],
          averageIqAtStart: 50,
          averageIqCurrent: 70,
          averageDelta: 20,
        }),
      );
    } finally {
      send.mockRestore();
    }
  });
});
