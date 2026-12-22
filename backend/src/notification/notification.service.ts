import { scopedHistoryText } from "src/common/utils/relation-history";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import {
  NotificationType,
  Permission,
  Roles,
  type User,
  type Prisma,
} from "@prisma/client";
import type { Requestor } from "src/user/entities/user.entity";
import { applicationScopeWhere } from "src/common/utils/application-scope";
import {
  applicationOrganizations,
  matchesApplicationScope,
  isScopedAdmin,
} from "src/common/utils/application-subscribers";
import { emailIn } from "src/common/utils/email.utils";
import { PrismaService } from "../prisma/prisma.service";
import { NotificationFiltersDto } from "./dto/notification-filters.dto";
const NOTIFICATION_EMAIL_NOT_FOUND = {
  code: "NOTIFICATION_EMAIL_NOT_FOUND",
  message: "No email is associated with this notification.",
};

// ReportManage est accordé globalement dès CONTRIBUTOR (cf. WRITE_PERMISSIONS,
// backend/src/permissions/role-to-permissions.ts) : ces rôles n'ont pas besoin d'être
// acteur de l'application pour gérer ses signalements.
const REPORT_MANAGE_ROLES: Roles[] = [Roles.CONTRIBUTOR, Roles.ADMIN];

function notificationsWhere(
  requestor: Requestor,
): Prisma.NotificationWhereInput {
  const scope = applicationScopeWhere(requestor);
  return {
    userId: requestor.id,
    ...(scope && { OR: [{ applicationId: null }, { application: scope }] }),
  };
}

const recipientSelect = {
  id: true,
  role: true,
  scopeOrganizationId: true,
} as const;
type Recipient = Pick<User, keyof typeof recipientSelect>;

@Injectable()
export class NotificationService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    userId: string,
    type: NotificationType,
    message: string,
    options?: { link?: string; applicationId?: string; emailLogId?: string },
  ) {
    return this.createForUsers([userId], type, message, options);
  }

  async createForUsers(
    userIds: string[],
    type: NotificationType,
    message: string,
    options?: { link?: string; applicationId?: string; emailLogId?: string },
  ) {
    try {
      await this.persistForUsers(userIds, type, message, options, this.prisma);
    } catch (error) {
      // La notification in-app est un complément à l'email : son échec ne doit jamais
      // faire échouer l'action métier qui la déclenche.
      Logger.error(
        `Échec de création de notification(s) de type ${type}`,
        error,
      );
    }
  }

  /** Variante stricte pour les traitements dont le journal dépend de l'écriture. */
  async persistForUsers(
    userIds: string[],
    type: NotificationType,
    message: string,
    options:
      | { link?: string; applicationId?: string; emailLogId?: string }
      | undefined,
    db: Pick<PrismaService, "notification">,
  ): Promise<number> {
    const ids = [...new Set(userIds)];
    if (!ids.length) return 0;
    const { count } = await db.notification.createMany({
      data: ids.map((userId) => ({
        userId,
        type,
        message,
        link: options?.link,
        applicationId: options?.applicationId,
        emailLogId: options?.emailLogId,
      })),
    });
    return count;
  }

  async findAllForUser(requestor: Requestor, filters: NotificationFiltersDto) {
    const { page = 0, pageSize = 15, order = "desc", isRead, type } = filters;
    const pageData = await this.prisma.notification.paginate({
      where: {
        ...notificationsWhere(requestor),
        ...(isRead === undefined ? {} : { isRead }),
        ...(type === undefined ? {} : { type }),
      },
      orderBy: [{ createdAt: order }, { id: order }],
      page,
      pageSize,
    });
    if (applicationScopeWhere(requestor)) {
      for (const notification of pageData.results) {
        if (
          notification.type === NotificationType.application_followed_changed
        ) {
          notification.message = scopedHistoryText(notification.message);
        }
      }
    }
    return pageData;
  }

  async countUnread(requestor: Requestor) {
    const count = await this.prisma.notification.count({
      where: { ...notificationsWhere(requestor), isRead: false },
    });
    return { count };
  }

  async markAsRead(requestor: Requestor, id: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, ...notificationsWhere(requestor) },
      data: { isRead: true },
    });
    if (count === 0) {
      throw new NotFoundException({
        code: "NOTIFICATION_NOT_FOUND",
        message: `Notification ${id} not found.`,
        params: { id },
      });
    }
  }

  async markAllAsRead(requestor: Requestor) {
    await this.prisma.notification.updateMany({
      where: { ...notificationsWhere(requestor), isRead: false },
      data: { isRead: true },
    });
  }

  async delete(requestor: Requestor, id: string) {
    const { count } = await this.prisma.notification.deleteMany({
      where: { id, ...notificationsWhere(requestor) },
    });
    if (count === 0) {
      throw new NotFoundException({
        code: "NOTIFICATION_NOT_FOUND",
        message: `Notification ${id} not found.`,
        params: { id },
      });
    }
  }

  async deleteMany(requestor: Requestor, ids: string[]) {
    await this.prisma.notification.deleteMany({
      where: { id: { in: ids }, ...notificationsWhere(requestor) },
    });
  }

  /**
   * Renvoie l'e-mail effectivement envoyé pour le même événement que cette notification, si
   * un tel e-mail existe : c'est ce contenu qui s'affiche au clic plutôt qu'une redirection
   * (#2280 — suite). 404 si la notification n'appartient pas à l'utilisateur ou si aucun
   * e-mail n'y est rattaché.
   */
  async findEmailForNotification(requestor: Requestor, notificationId: string) {
    const notification = await this.prisma.notification.findFirst({
      where: { id: notificationId, ...notificationsWhere(requestor) },
      select: { emailLogId: true },
    });
    if (!notification?.emailLogId) {
      throw new NotFoundException(NOTIFICATION_EMAIL_NOT_FOUND);
    }
    const emailLog = await this.prisma.emailLog.findUnique({
      where: { id: notification.emailLogId },
    });
    if (!emailLog) {
      throw new NotFoundException(NOTIFICATION_EMAIL_NOT_FOUND);
    }
    return emailLog;
  }

  /**
   * Comme dans actorTypePermissions, le rôle remplace les droits historiques
   * dès son rattachement, même si sa matrice est absente.
   */
  private async findActorUsers(
    applicationId: string,
    permission:
      typeof Permission.TechnologyWrite | typeof Permission.ReportManage,
  ) {
    const required = { [permission]: true };
    const actors = await this.prisma.actor.findMany({
      where: {
        applicationId,
        isGroup: false,
        email: { not: null },
        actorType: {
          OR: [
            { roleType: { permissions: required } },
            { roleTypeId: null, appPermissions: { some: required } },
          ],
        },
      },
      select: { email: true },
    });
    const emails = actors
      .map((actor) => actor.email)
      .filter((email): email is string => Boolean(email));
    if (emails.length === 0) return [];
    return this.prisma.user.findMany({
      // #2501 : `in` est strict sur la casse.
      where: emailIn(emails),
      select: recipientSelect,
    });
  }

  /** Les fins de vie ciblent uniquement les acteurs de l'application (#2236). */
  async findUsersToNotifyForTechnology(
    applicationId: string,
  ): Promise<string[]> {
    const users = await this.findActorUsers(
      applicationId,
      Permission.TechnologyWrite,
    );
    return this.recipientIdsForApplication(users, applicationId);
  }

  /** Les signalements ciblent aussi les gestionnaires globaux et individuels. */
  async findUsersWithReportManagePermission(
    applicationId?: string,
  ): Promise<string[]> {
    const [roleUsers, additionalPermissionUsers, actorUsers] =
      await Promise.all([
        this.prisma.user.findMany({
          where: { role: { in: REPORT_MANAGE_ROLES } },
          select: recipientSelect,
        }),
        this.prisma.user.findMany({
          where: { additionalPermissions: { has: Permission.ReportManage } },
          select: recipientSelect,
        }),
        applicationId
          ? this.findActorUsers(applicationId, Permission.ReportManage)
          : Promise.resolve([]),
      ]);

    return this.recipientIdsForApplication(
      [...roleUsers, ...additionalPermissionUsers, ...actorUsers],
      applicationId,
    );
  }

  // Un changement de périmètre peut retirer l'accès au déclarant lui-même.
  // Charger les rattachements de la fiche une fois pour tous les destinataires.
  async recipientIdsForApplication(
    users: Recipient[],
    applicationId?: string,
  ): Promise<string[]> {
    const scoped = users.filter(isScopedAdmin);
    if (!applicationId || !scoped.length) {
      return [...new Set(users.map((user) => user.id))];
    }
    const [application, scopes] = await Promise.all([
      this.prisma.application.findUniqueOrThrow({
        where: { id: applicationId },
        select: applicationOrganizations,
      }),
      this.prisma.organization.findMany({
        where: { id: { in: scoped.map((user) => user.scopeOrganizationId) } },
        select: { id: true, path: true },
      }),
    ]);
    const allowed = new Set(
      scopes
        .filter((scope) => matchesApplicationScope(application, scope.path))
        .map((scope) => scope.id),
    );
    const recipients = users.filter(
      (user) => !isScopedAdmin(user) || allowed.has(user.scopeOrganizationId),
    );
    return [...new Set(recipients.map((user) => user.id))];
  }
}
