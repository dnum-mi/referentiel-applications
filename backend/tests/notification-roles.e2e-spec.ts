import { Permission } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { NotificationService } from "src/notification/notification.service";
import { ActorTypeFaker } from "./fakers/actor-type.faker";
import { getPrismaClient } from "./fakers/prisma";
import { UserFaker } from "./fakers/user.faker";
import { setupTestSuite } from "./setup";

describe("Destinataires des notifications par rôle fonctionnel", () => {
  const app = setupTestSuite();
  const prisma = getPrismaClient();

  it("suit les changements de droits du rôle et réserve les anciens droits aux types sans rôle", async () => {
    const service = app().get(NotificationService);
    const user = await UserFaker.create();
    const type = await ActorTypeFaker.create([
      Permission.TechnologyWrite,
      Permission.ReportManage,
    ]);
    const role = await prisma.roleType.create({
      data: { code: randomUUID(), label: "Gestion des notifications" },
    });
    const application = await prisma.application.create({
      data: {
        label: randomUUID(),
        description: "Test des notifications",
        actors: {
          create: { actorTypeId: type.id, email: user.email.toUpperCase() },
        },
      },
    });

    async function receivesAlerts() {
      const technologies = await service.findUsersToNotifyForTechnology(
        application.id,
      );
      const reports = await service.findUsersWithReportManagePermission(
        application.id,
      );
      return {
        technology: technologies.includes(user.id),
        report: reports.includes(user.id),
      };
    }

    try {
      expect(await receivesAlerts()).toEqual({
        technology: true,
        report: true,
      });

      // Même sans matrice, le rôle remplace les anciennes permissions.
      await prisma.actorType.update({
        where: { id: type.id },
        data: { roleTypeId: role.id },
      });
      expect(await receivesAlerts()).toEqual({
        technology: false,
        report: false,
      });

      await prisma.rolePermissions.create({
        data: { roleTypeId: role.id, TechnologyWrite: true },
      });
      expect(await receivesAlerts()).toEqual({
        technology: true,
        report: false,
      });

      await prisma.rolePermissions.update({
        where: { roleTypeId: role.id },
        data: { TechnologyWrite: false, ReportManage: true },
      });
      expect(await receivesAlerts()).toEqual({
        technology: false,
        report: true,
      });

      // Les nouveaux types liés à un rôle n'ont pas de matrice historique.
      await prisma.appPermissions.delete({ where: { actorTypeId: type.id } });
      await prisma.rolePermissions.update({
        where: { roleTypeId: role.id },
        data: { TechnologyWrite: true },
      });
      expect(await receivesAlerts()).toEqual({
        technology: true,
        report: true,
      });
    } finally {
      await prisma.application.delete({ where: { id: application.id } });
      await prisma.actorType.delete({ where: { id: type.id } });
      await prisma.roleType.delete({ where: { id: role.id } });
      await prisma.user.delete({ where: { id: user.id } });
    }
  });
});
