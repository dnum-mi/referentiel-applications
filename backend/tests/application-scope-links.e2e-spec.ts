import { NotificationService } from "src/notification/notification.service";
import { NotificationType, RelationType, Roles } from "@prisma/client";
import request from "supertest";
import { ActorTypeFaker } from "./fakers/actor-type.faker";
import { ApplicationFaker } from "./fakers/application.faker";
import { OrganizationFaker } from "./fakers/organization.faker";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { getToken } from "./getToken";
import { setupTestSuite } from "./setup";

describe("US-14 — relations et signalements d'un administrateur de périmètre", () => {
  const app = setupTestSuite();
  const api = () => request(app().getHttpServer());
  const prisma = getPrismaClient();
  const key = `us14-links-${Date.now()}`;
  let scoped: string;
  let adminId: string;
  let global: string;
  let source: string;
  let target: string;
  let outside: string;
  let visibleLink: string;
  let hiddenLink: string;
  let visibleReport: string;
  let hiddenReport: string;
  const relations = () => `/applications/${source}/relations`;
  const reports = () => `/applications/${source}/reports`;

  beforeAll(async () => {
    const owner = await UserFaker.create({ role: Roles.ADMIN });
    const admin = await UserFaker.create({ role: Roles.ADMIN });
    const parent = await OrganizationFaker.create({ path: key });
    const child = await OrganizationFaker.create({ path: `${key}/child` });
    const other = await OrganizationFaker.create({ path: `${key}-other` });
    await admin.update({ scopeOrganization: { connect: { id: parent.id } } });
    adminId = admin.id;
    scoped = `Bearer ${getToken(admin)}`;
    global = `Bearer ${getToken(owner)}`;

    const actorType = await ActorTypeFaker.create();
    const createApplication = async (organizationId: string) => {
      const { id } = await ApplicationFaker.create(owner);
      await prisma.actor.create({
        data: {
          applicationId: id,
          actorTypeId: actorType.id,
          organizationId,
          email: `${id}@example.local`,
        },
      });
      return id;
    };
    source = await createApplication(parent.id);
    target = await createApplication(child.id);
    outside = await createApplication(other.id);
    const isolated = await createApplication(parent.id);

    const link = (
      applicationSourceId: string,
      applicationTargetId: string,
      type: RelationType,
      mediationServiceId?: string,
    ) =>
      prisma.relation.create({
        data: {
          applicationSourceId,
          applicationTargetId,
          type,
          mediationServiceId,
        },
      });
    visibleLink = (await link(source, target, RelationType.is_part_of)).id;
    hiddenLink = (await link(outside, source, RelationType.is_part_of)).id;
    await link(source, target, RelationType.is_service_user_of, outside);
    await link(target, outside, RelationType.is_part_of);
    await link(outside, isolated, RelationType.is_part_of);

    const report = (description: string, applicationId?: string) =>
      prisma.report.create({
        data: {
          description: key + description,
          applicationId,
          notifierId: admin.id,
        },
      });
    hiddenReport = (await report("-a", outside)).id;
    visibleReport = (await report("-b", source)).id;
    await report("-c");
  });

  it("filtre les sources, cibles et médiations avant la traversée du graphe", async () => {
    const list = await api()
      .get(relations())
      .set("Authorization", scoped)
      .expect(200);
    expect(list.body).toEqual([expect.objectContaining({ id: visibleLink })]);
    const graph = await api()
      .get(`${relations()}/graph?depth=5`)
      .set("Authorization", scoped)
      .expect(200);
    expect(graph.body.edges).toEqual([
      expect.objectContaining({ id: visibleLink }),
    ]);
    expect(graph.body.nodes.map(({ id }) => id).sort()).toEqual(
      [source, target].sort(),
    );
    const full = await api()
      .get(relations())
      .set("Authorization", global)
      .expect(200);
    expect(full.body).toHaveLength(3);
  });

  it("ne permet pas de lire, modifier ou supprimer un lien masqué via une fiche visible", async () => {
    const path = `${relations()}/${hiddenLink}`;
    await api().get(path).set("Authorization", scoped).expect(404);
    await api()
      .patch(path)
      .set("Authorization", scoped)
      .send({ applicationTargetId: target, type: RelationType.is_part_of })
      .expect(404);
    await api().delete(path).set("Authorization", scoped).expect(404);
    await api().get(path).set("Authorization", global).expect(200);
  });

  it("refuse les corrélations, successions et médiations hors périmètre y compris lors d'une modification", async () => {
    const correlation = {
      applicationTargetId: outside,
      type: RelationType.is_correlated_with,
    };
    await api()
      .post(relations())
      .set("Authorization", scoped)
      .send(correlation)
      .expect(403);
    await api()
      .post(`${relations()}/successor`)
      .set("Authorization", scoped)
      .send({ successorId: outside })
      .expect(403);
    await api()
      .post(relations())
      .set("Authorization", scoped)
      .send({
        applicationTargetId: target,
        type: RelationType.use_sso_of,
        mediationServiceId: outside,
      })
      .expect(403);
    await api()
      .patch(`${relations()}/${visibleLink}`)
      .set("Authorization", scoped)
      .send(correlation)
      .expect(403);
    const current = await api()
      .get(`${relations()}/${visibleLink}`)
      .set("Authorization", scoped)
      .expect(200);
    expect(current.body.applicationTargetId).toBe(target);
  });

  it("gère les relations entre fiches du périmètre", async () => {
    const created = await api()
      .post(relations())
      .set("Authorization", scoped)
      .send({
        applicationTargetId: target,
        type: RelationType.is_correlated_with,
      })
      .expect(201);
    const path = `${relations()}/${created.body.id}`;
    await api()
      .patch(path)
      .set("Authorization", scoped)
      .send({
        applicationTargetId: created.body.applicationTargetId,
        type: RelationType.use_sso_of,
      })
      .expect(200);
    await api().delete(path).set("Authorization", scoped).expect(204);
  });

  it.each(["run", "suggestion/accept", "suggestion/reject"])(
    "réserve la revue globale des doublons à l'administration globale (%s)",
    async (path) => {
      await api()
        .post(`/correlation-suggestions/${path}`)
        .set("Authorization", scoped)
        .expect(403);
    },
  );

  it("applique le périmètre avant recherche, tri, pagination et décompte, même pour ses propres signalements", async () => {
    const search = (authorization: string, all: boolean) =>
      api()
        .get("/reports")
        .set("Authorization", authorization)
        .query({
          all,
          searchReport: key,
          sortBy: "description",
          order: "asc",
          limit: 1,
        })
        .expect(200);
    for (const all of [true, false]) {
      const { body } = await search(scoped, all);
      expect(body.total).toBe(2);
      expect(body.results).toEqual([
        expect.objectContaining({ id: visibleReport }),
      ]);
    }
    const { body } = await search(global, true);
    expect(body.total).toBe(3);
    expect(body.results[0].id).toBe(hiddenReport);
  });

  it("protège les signalements hors périmètre via les deux routes et vérifie la fiche de rattachement", async () => {
    await api()
      .post("/reports")
      .set("Authorization", scoped)
      .send({ applicationId: outside, description: key })
      .expect(403);
    await api()
      .patch(`/reports/${hiddenReport}`)
      .set("Authorization", scoped)
      .send({ notes: key })
      .expect(404);
    await api()
      .get(`${reports()}/${hiddenReport}`)
      .set("Authorization", scoped)
      .expect(404);
    await api()
      .get(`/applications/${target}/reports/${visibleReport}`)
      .set("Authorization", scoped)
      .expect(404);
    await api()
      .delete(`${reports()}/${hiddenReport}`)
      .set("Authorization", scoped)
      .expect(404);
    const unchanged = await prisma.report.findUniqueOrThrow({
      where: { id: hiddenReport },
    });
    expect(unchanged.notes).toBe("");
    await api()
      .get(`${reports()}/${visibleReport}`)
      .set("Authorization", scoped)
      .expect(200);
    await api()
      .patch(`/reports/${visibleReport}`)
      .set("Authorization", scoped)
      .send({ notes: key })
      .expect(200);
  });

  it("réserve les alertes sur les signalements aux gestionnaires du périmètre", async () => {
    const service = app().get(NotificationService);
    await expect(
      service.findUsersWithReportManagePermission(target),
    ).resolves.toContain(adminId);
    await expect(
      service.findUsersWithReportManagePermission(outside),
    ).resolves.not.toContain(adminId);
    await expect(
      service.findUsersWithReportManagePermission(),
    ).resolves.toContain(adminId);
  });

  it("masque les anciennes notifications hors périmètre, leur courriel et leur état de lecture", async () => {
    const log = await prisma.emailLog.create({
      data: {
        to: "admin@example.test",
        subject: key,
        html: key,
        text: key,
        wasSent: false,
      },
    });
    const create = (applicationId?: string) =>
      prisma.notification.create({
        data: {
          userId: adminId,
          type: NotificationType.report_created,
          message: key,
          applicationId,
          emailLogId: log.id,
        },
      });
    const visible = await create(source);
    const general = await create();
    const hidden = await create(outside);

    const list = await api()
      .get("/notifications")
      .set("Authorization", scoped)
      .query({ type: NotificationType.report_created, isRead: false })
      .expect(200);
    expect(list.body.total).toBe(2);
    expect(list.body.results.map(({ id }) => id).sort()).toEqual(
      [general.id, visible.id].sort(),
    );
    await api()
      .get("/notifications/unread-count")
      .set("Authorization", scoped)
      .expect(200, { count: 2 });
    await api()
      .get(`/notifications/${visible.id}/email`)
      .set("Authorization", scoped)
      .expect(200);
    await api()
      .get(`/notifications/${hidden.id}/email`)
      .set("Authorization", scoped)
      .expect(404);
    await api()
      .patch(`/notifications/${hidden.id}/read`)
      .set("Authorization", scoped)
      .expect(404);
    await api()
      .delete(`/notifications/${hidden.id}`)
      .set("Authorization", scoped)
      .expect(404);
    await api()
      .patch("/notifications/read-all")
      .set("Authorization", scoped)
      .expect(204);
    await api()
      .get("/notifications/unread-count")
      .set("Authorization", scoped)
      .expect(200, { count: 0 });
    await api()
      .delete("/notifications/bulk")
      .set("Authorization", scoped)
      .send({ ids: [visible.id, general.id, hidden.id] })
      .expect(204);
    expect(
      await prisma.notification.findMany({
        where: { userId: adminId, message: key },
        select: { id: true, isRead: true },
      }),
    ).toEqual([{ id: hidden.id, isRead: false }]);
  });
});
