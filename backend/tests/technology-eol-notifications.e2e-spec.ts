import { ConfigService } from "@nestjs/config";
import { NotificationService } from "src/notification/notification.service";
import type { PrismaService } from "src/prisma/prisma.service";
import { EolNotificationService } from "src/technology/eol-notification.service";
import { getPrismaClient } from "./fakers/prisma";

describe("Alertes de fin de vie — persistance et concurrence", () => {
  const prisma = getPrismaClient();
  let applicationId: string;
  let userId: string;

  beforeEach(async () => {
    const app = await prisma.application.create({
      data: { label: "Alertes #2518", description: "Test de reprise" },
    });
    applicationId = app.id;
    const status = await prisma.applicationStatus.create({
      data: { applicationId, status: "in_production" },
    });
    await prisma.application.update({
      where: { id: applicationId },
      data: { currentStatusId: status.id },
    });
    const user = await prisma.user.create({
      data: { email: `${applicationId}@example.org` },
    });
    userId = user.id;
    await prisma.technologyStack.create({
      data: {
        applicationId,
        technology: "Base de données",
        product: "PostgreSQL",
        version: "13",
        eolDate: new Date("2020-01-01"),
      },
    });
  });
  afterEach(async () => {
    await prisma.application.delete({ where: { id: applicationId } });
    await prisma.user.delete({ where: { id: userId } });
  });
  afterAll(() => prisma.$disconnect());

  // Isoler la sélection du cron des fixtures des autres suites, en gardant
  // les transactions, le journal et les notifications sur PostgreSQL.
  function worker(recipients: () => Promise<string[]>) {
    const db = prisma.$extends({
      query: {
        technologyStack: {
          findMany({ args, query }) {
            return query({ ...args, where: { ...args.where, applicationId } });
          },
        },
      },
    }) as unknown as PrismaService;
    const notifications = new NotificationService(db);
    jest
      .spyOn(notifications, "findUsersToNotifyForTechnology")
      .mockImplementation(recipients);
    return new EolNotificationService(
      db,
      notifications,
      new ConfigService({ technology: { eolNotifyEnabled: true } }),
    );
  }

  async function counts() {
    return Promise.all([
      prisma.notification.count({ where: { applicationId } }),
      prisma.notificationLog.count({ where: { applicationId } }),
    ]);
  }

  it("réessaie après l'échec réel de la clé étrangère, puis déduplique les destinataires", async () => {
    const service = worker(
      jest
        .fn()
        .mockResolvedValueOnce(["utilisateur-absent"])
        .mockResolvedValue([userId, userId]),
    );
    expect(await service.notifyPendingEndOfLife()).toEqual({
      newlyConcerned: 0,
      applications: 0,
      notified: 0,
    });
    expect(await counts()).toEqual([0, 0]);
    expect(await service.notifyPendingEndOfLife()).toEqual({
      newlyConcerned: 1,
      applications: 1,
      notified: 1,
    });
    expect(await service.notifyPendingEndOfLife()).toMatchObject({
      notified: 0,
    });
    expect(await counts()).toEqual([1, 1]);
  });

  it("ne valide qu'une émission quand les deux réplicas ont lu un journal vide", async () => {
    let release!: () => void;
    const bothReady = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const recipients = async () => {
      if (++calls === 2) release();
      await bothReady;
      return [userId];
    };
    const results = await Promise.all([
      worker(recipients).notifyPendingEndOfLife(),
      worker(recipients).notifyPendingEndOfLife(),
    ]);
    expect(results).toEqual(
      expect.arrayContaining([
        { newlyConcerned: 1, applications: 1, notified: 1 },
        { newlyConcerned: 0, applications: 0, notified: 0 },
      ]),
    );
    expect(await counts()).toEqual([1, 1]);
  });

  it("journalise la première passe sans destinataire", async () => {
    const service = worker(async () => []);
    expect(await service.notifyPendingEndOfLife()).toEqual({
      newlyConcerned: 1,
      applications: 1,
      notified: 0,
    });
    expect(await counts()).toEqual([0, 1]);
  });
});
