import {
  applicationScopeWhere,
  assertApplicationInScope,
} from "src/common/utils/application-scope";
import { samePermissions } from "./utils/permissions";
import {
  IMPERSONATION_ADMIN_REQUIRED,
  IMPERSONATION_DIRECT_LOGIN_REQUIRED,
  IMPERSONATION_TARGET_BLOCKED,
  USER_NOT_FOUND,
} from "src/common/http/error-responses";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { NotificationType, Prisma, Roles, UserType } from "@prisma/client";
import { PaginatedResponseDto } from "src/common/dto";
import { NotificationService } from "src/notification/notification.service";
import { OrganizationMaiaReferencesService } from "src/organization-maia-references/organization-maia-references.service";
import { PrismaService } from "src/prisma/prisma.service";
import { UserFilterDto } from "./dto/filters.dto";
import { organizationWithinScope } from "src/common/utils/organization-scope.utils";
import { SyncOrganizationsDto } from "./dto/sync-organizations.dto";
import { UpdateUserDto, UpdateUserPreferencesDto } from "./dto/update-user.dto";
import { Requestor, UserEntity } from "./entities/user.entity";
import {
  getFullNameFromMaia,
  getOrganizationPathFromMaia,
} from "./utils/maia.tools";
import { ScopedPermissionService } from "./scope-permission/scoped-permission.service";
import { UserPermissionLogService } from "./user-permission-log.service";
import { LoggerService } from "src/logger/logger.service";
import { EmailService } from "src/email/email.service";
import { emailEquals, normalizeEmail } from "src/common/utils/email.utils";
import { MaiaUnavailableException } from "./errors/maia-unavailable.exception";
import { DELEGATED_AUTH } from "src/permissions/delegated-auth";
import { impersonateWithinCeiling } from "src/permissions/impersonation-auth";
import { encryptGristApiKey } from "src/grist/grist-api-key";

import {
  RolesWording,
  formatPermissionList,
} from "src/permissions/permission-labels";

function isEmailConflict(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return false;
  }
  const target = error.meta?.target;
  return Array.isArray(target) && target.length === 1 && target[0] === "email";
}

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly userPermissionLogService: UserPermissionLogService,
    private readonly organizationMaiaReferencesService: OrganizationMaiaReferencesService,
    private readonly scopedPermissionService: ScopedPermissionService,
    private readonly logger: LoggerService,
    private readonly emailService: EmailService,
    private readonly notificationService: NotificationService,
  ) {}

  // #2501 : l'e-mail du SSO est normalisé (minuscules) — sinon deux graphies du même compte
  // créaient deux utilisateurs, et l'acteur saisi avec une majuscule ne donnait aucun droit.
  async findOrCreateByEmail(email: string): Promise<UserEntity | null> {
    const normalized = normalizeEmail(email);
    const existingUser = await this.findByEmailWithRelations(normalized);

    if (existingUser) {
      return existingUser;
    }

    return this.createUser(normalized);
  }

  // Recherche insensible à la casse : les comptes créés avant la normalisation (ou injectés
  // hors API) restent reconnus, sans doublon.
  findByEmailWithRelations(email: string): Promise<UserEntity | null> {
    return this.prisma.user.findFirst({
      where: { email: emailEquals(email) },
      include: {
        organization: true,
        followedApplications: true,
        scopeOrganization: true,
      },
    });
  }

  async createUser(rawEmail: string) {
    const email = normalizeEmail(rawEmail);
    let organizationPath: string | null = null;
    try {
      organizationPath = await getOrganizationPathFromMaia(email);
    } catch (error) {
      if (!(error instanceof MaiaUnavailableException)) throw error;
      this.logger.warn(
        `[MAIA] Création de compte sans organisation (${error.reason}) ; rattrapage par synchronisation MAIA.`,
      );
    }
    const data: Prisma.UserCreateArgs["data"] = {
      email,
      role: Roles.VISITOR,
    };

    if (organizationPath) {
      const { organization } =
        await this.findOrCreateOrganizationFromPath(organizationPath);
      data.organizationId = organization.id;
    }

    const insert = this.prisma.user.create({
      data,
      include: {
        organization: true,
        followedApplications: true,
        scopeOrganization: true,
      },
    });

    let user: Awaited<typeof insert>;
    try {
      user = await insert;
    } catch (error) {
      // Deux requêtes SSO peuvent constater simultanément l'absence du compte.
      // Seule la création gagnante journalise le rôle initial.
      if (isEmailConflict(error)) {
        const existing = await this.findByEmailWithRelations(email);
        if (existing) return existing;
      }
      throw error;
    }

    await this.userPermissionLogService.log(user);
    return user;
  }

  async updateSubscription(
    user: Requestor,
    applicationId: string,
    action: "connect" | "disconnect",
  ) {
    await assertApplicationInScope(this.prisma, user, applicationId);
    return this.prisma.user.update({
      where: { id: user.id },
      data: { followedApplications: { [action]: { id: applicationId } } },
      select: {
        followedApplications: {
          where: applicationScopeWhere(user),
          select: { id: true, label: true },
        },
      },
    });
  }

  async update(id: string, updateUserDto: UpdateUserDto, requestor: Requestor) {
    await this.scopedPermissionService.assertCanUpdate(
      id,
      updateUserDto,
      requestor,
    );

    this.logger.log(
      `[AdminPanel] Début mise à jour utilisateur ${id} par ${requestor.id} - changes: ${JSON.stringify({ role: updateUserDto.role, organizationId: updateUserDto.organizationId, scopeOrganizationId: updateUserDto.scopeOrganizationId, additionalPermissions: updateUserDto.additionalPermissions })}`,
    );

    const previousUser = await this.prisma.user.findUnique({
      where: { id },
      include: { organization: true },
    });

    const user = await this.prisma.user.update({
      where: { id },
      data: {
        role: updateUserDto.role,
        organizationId: updateUserDto.organizationId,
        scopeOrganizationId: updateUserDto.scopeOrganizationId,
        additionalPermissions: [
          ...new Set(updateUserDto.additionalPermissions || []),
        ],
      },
      include: { organization: true },
    });

    await this.userPermissionLogService.log(user, requestor);

    this.logger.log(
      `[AdminPanel] Utilisateur ${id} mis à jour avec succès par ${requestor.id}`,
    );

    const organizationChanged =
      previousUser?.organizationId !== updateUserDto.organizationId;

    if (organizationChanged && user.email) {
      const newOrg = user.organization;
      const emailLog =
        await this.emailService.sendUserOrganizationChangedNotification({
          to: user.email,
          userEmail: user.email,
          oldOrganization: previousUser?.organization?.path ?? null,
          newOrganization: newOrg?.path ?? null,
        });
      await this.notificationService.create(
        user.id,
        NotificationType.user_organization_changed,
        `Votre organisation a été mise à jour${newOrg?.path ? ` : ${newOrg.path}` : ""}.`,
        { link: "/profil", emailLogId: emailLog?.id },
      );
    }

    const roleChanged = previousUser?.role !== user.role;
    const permissionsChanged = !samePermissions(
      previousUser?.additionalPermissions ?? [],
      user.additionalPermissions,
    );

    if ((roleChanged || permissionsChanged) && user.email) {
      const emailLog =
        await this.emailService.sendUserPermissionsChangedNotification({
          to: user.email,
          userEmail: user.email,
          role: user.role,
          additionalPermissions: user.additionalPermissions,
          changedByEmail: requestor.email,
        });
      const changeDetails = [
        roleChanged
          ? `rôle : ${previousUser ? RolesWording[previousUser.role] : "Non renseigné"} → ${RolesWording[user.role]}`
          : null,
        permissionsChanged
          ? `permissions supplémentaires : ${formatPermissionList(user.additionalPermissions) || "aucune"}`
          : null,
      ]
        .filter(Boolean)
        .join(" ; ");
      await this.notificationService.create(
        user.id,
        NotificationType.user_permissions_changed,
        `Vos droits d'accès ont été modifiés (${changeDetails}).`,
        { link: "/profil", emailLogId: emailLog?.id },
      );
    }

    return user;
  }

  async block(id: string, requestor: Requestor) {
    if (id === requestor.id) {
      throw new BadRequestException({
        code: "SELF_BLOCK_FORBIDDEN",
        message: "You cannot block your own access.",
      });
    }

    await this.scopedPermissionService.assertCanBlock(id, requestor);

    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target) {
      throw new NotFoundException(USER_NOT_FOUND);
    }

    const user = await this.prisma.user.update({
      where: { id },
      data: {
        isBlocked: true,
        blockedAt: new Date(),
        blockedById: requestor.id,
      },
      include: { organization: true },
    });

    this.logger.warn(
      `[AdminPanel] Utilisateur ${id} bloqué par ${requestor.id}`,
    );

    let blockedEmailLog = null;
    if (user.email) {
      blockedEmailLog = await this.emailService.sendUserBlockedNotification({
        to: user.email,
        userEmail: user.email,
        changedByEmail: requestor.email,
      });
    }
    await this.notificationService.create(
      user.id,
      NotificationType.user_blocked,
      `Votre compte a été bloqué${requestor.email ? ` par ${requestor.email}` : ""}.`,
      { emailLogId: blockedEmailLog?.id },
    );

    return user;
  }

  async unblock(id: string, requestor: Requestor) {
    await this.scopedPermissionService.assertCanBlock(id, requestor);

    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target) {
      throw new NotFoundException(USER_NOT_FOUND);
    }

    const user = await this.prisma.user.update({
      where: { id },
      data: {
        isBlocked: false,
        blockedAt: null,
        blockedById: null,
      },
      include: { organization: true },
    });

    this.logger.warn(
      `[AdminPanel] Utilisateur ${id} débloqué par ${requestor.id}`,
    );

    let unblockedEmailLog = null;
    if (user.email) {
      unblockedEmailLog = await this.emailService.sendUserUnblockedNotification(
        {
          to: user.email,
          userEmail: user.email,
          changedByEmail: requestor.email,
        },
      );
    }
    await this.notificationService.create(
      user.id,
      NotificationType.user_unblocked,
      `Votre compte a été débloqué${requestor.email ? ` par ${requestor.email}` : ""}.`,
      { emailLogId: unblockedEmailLog?.id },
    );

    return user;
  }

  async updateOwnPreferences(
    id: string,
    updateUserPreferencesDto: UpdateUserPreferencesDto,
  ) {
    return this.prisma.user.update({
      where: { id },
      data: {
        emailNotificationsEnabled:
          updateUserPreferencesDto.emailNotificationsEnabled,
        gristDocIds: updateUserPreferencesDto.gristDocIds && [
          ...new Set(updateUserPreferencesDto.gristDocIds),
        ],
        // L'API Grist est servie à la racine de l'instance : une URL de document collée telle
        // quelle est ramenée à son origine.
        gristUrl:
          updateUserPreferencesDto.gristUrl &&
          new URL(updateUserPreferencesDto.gristUrl).origin,
        // Chiffrée en base ; null efface la clé, undefined la laisse inchangée.
        gristApiKey:
          updateUserPreferencesDto.gristApiKey &&
          encryptGristApiKey(updateUserPreferencesDto.gristApiKey),
      },
    });
  }

  /// La clé d'API Grist n'est jamais renvoyée : le profil indique seulement si elle est renseignée.
  async hasGristApiKey(id: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { gristApiKey: true },
    });
    return !!user?.gristApiKey;
  }

  async findAll(
    filters: UserFilterDto,
    requestor: Requestor,
  ): Promise<PaginatedResponseDto<UserEntity>> {
    const where: Prisma.UserWhereInput = {};

    where.type = { in: filters.type };

    const requestorScopePath = requestor.scopeOrganization?.path;
    if (requestorScopePath) {
      // #2370 : un `startsWith` nu laissait un admin scopé `/SG` lister les utilisateurs
      // de `/SGAMI` — qu'il ne peut ni modifier, ni bloquer, ni impersonnifier
      // (ScopedPermissionService ancre bien, lui, sa comparaison), mais qui n'avaient pas
      // à lui être exposés.
      where.organization = organizationWithinScope(requestorScopePath);
    }

    if (filters.search) {
      where.OR = [
        {
          email: {
            contains: filters.search,
            mode: "insensitive",
          },
        },
        {
          organization: {
            path: {
              contains: filters.search,
              mode: "insensitive",
            },
          },
        },
      ];
    }

    let orderBy: Prisma.UserOrderByWithRelationInput;

    if (filters.sortBy === "organisation") {
      orderBy = {
        organization: {
          path: filters.order || "asc",
        },
      };
    } else {
      const sortField = filters.sortBy || "email";
      const order = filters.order ?? "asc";
      // lastPermissionChangeAt est nullable (jamais modifié) : Prisma n'accepte la forme
      // { sort, nulls } que pour les champs nullables, d'où le cas particulier ici.
      orderBy =
        sortField === "lastPermissionChangeAt"
          ? { [sortField]: { sort: order, nulls: "last" } }
          : { [sortField]: order };
    }

    const paginated = await this.prisma.user.paginate({
      where,
      include: {
        organization: true,
        scopeOrganization: true,
      },
      orderBy,
      page: filters.page,
      pageSize: filters.pageSize,
    });

    const lastChangedByIds = [
      ...new Set(
        paginated.results
          .flatMap((user) => [
            user.lastPermissionChangedById,
            user.lastPermissionChangedByImpersonatorId,
          ])
          .filter((id): id is string => id !== null),
      ),
    ];
    const lastChangedByUsers = lastChangedByIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: lastChangedByIds } },
          select: { id: true, email: true },
        })
      : [];
    const emailById = new Map(
      lastChangedByUsers.map((user) => [user.id, user.email]),
    );

    return {
      ...paginated,
      results: paginated.results.map((user) => ({
        ...user,
        lastPermissionChangedByEmail: user.lastPermissionChangedById
          ? (emailById.get(user.lastPermissionChangedById) ?? null)
          : null,
        // Administrateur réel si la dernière modification a été faite sous impersonation (#2061).
        lastPermissionChangedByImpersonatorEmail:
          user.lastPermissionChangedByImpersonatorId
            ? (emailById.get(user.lastPermissionChangedByImpersonatorId) ??
              null)
            : null,
      })),
    };
  }

  private async withVisibleSubscriptions(
    requestor: Requestor,
  ): Promise<Requestor> {
    const scope = applicationScopeWhere(requestor);
    if (!scope || !requestor.followedApplications?.length) return requestor;
    const followedApplications = await this.prisma.application.findMany({
      where: {
        ...scope,
        id: { in: requestor.followedApplications.map(({ id }) => id) },
      },
      select: { id: true, label: true },
    });
    return { ...requestor, followedApplications };
  }

  async getCurrentUser(requestor: Requestor): Promise<UserEntity> {
    return {
      ...(await this.withVisibleSubscriptions(requestor)),
      hasGristApiKey: await this.hasGristApiKey(requestor.id),
    };
  }

  findPermissionLogs(userId: string) {
    return this.userPermissionLogService.findAllForUser(userId);
  }

  findByIdWithRelations(id: string): Promise<UserEntity | null> {
    return this.prisma.user.findUnique({
      where: { id },
      include: {
        organization: true,
        followedApplications: true,
        scopeOrganization: true,
      },
    });
  }

  async startImpersonation(
    admin: Requestor,
    targetId: string,
  ): Promise<UserEntity> {
    if (admin[DELEGATED_AUTH] || admin.type === UserType.bot) {
      throw new ForbiddenException(IMPERSONATION_DIRECT_LOGIN_REQUIRED);
    }
    if (admin.id === targetId) {
      throw new BadRequestException({
        code: "SELF_IMPERSONATION_FORBIDDEN",
        message: "You cannot impersonate yourself.",
      });
    }
    // #2505 : même verrou que le middleware `x-impersonate-user-id` — la permission
    // AdminPanelManage (déléguable) ne suffit pas, il faut le rôle administrateur.
    if (admin.role !== Roles.ADMIN) {
      throw new ForbiddenException(IMPERSONATION_ADMIN_REQUIRED);
    }

    const target = await this.findByIdWithRelations(targetId);
    if (!target) {
      throw new NotFoundException(USER_NOT_FOUND);
    }
    if (target.type === UserType.bot) {
      throw new BadRequestException({
        code: "SERVICE_ACCOUNT_IMPERSONATION_FORBIDDEN",
        message: "A service account cannot be impersonated.",
      });
    }
    if (target.isBlocked) {
      throw new BadRequestException(IMPERSONATION_TARGET_BLOCKED);
    }

    // Un admin scopé ne peut impersonner que dans son périmètre (#2217).
    await this.scopedPermissionService.assertCanImpersonate(targetId, admin);
    const principal = impersonateWithinCeiling(admin, target);

    await this.prisma.impersonationLog.create({
      data: { adminId: admin.id, targetId },
    });

    this.logger.warn(
      `[Impersonation] ${admin.email} (admin ${admin.id}) impersonne ${target.email} (${target.id})`,
    );

    return this.withVisibleSubscriptions(principal);
  }

  async stopImpersonation(adminId: string, targetId: string): Promise<void> {
    const openLog = await this.prisma.impersonationLog.findFirst({
      where: { adminId, targetId, endedAt: null },
      orderBy: { startedAt: "desc" },
    });

    if (openLog) {
      await this.prisma.impersonationLog.update({
        where: { id: openLog.id },
        data: { endedAt: new Date() },
      });
    }

    this.logger.warn(
      `[Impersonation] Fin de l'impersonation de ${targetId} par l'admin ${adminId}`,
    );
  }

  async syncOrganizationFromMaiaByEmail(email: string) {
    // Un acteur référencé peut ne jamais se connecter : la recherche MAIA ne
    // nécessite pas de compte utilisateur RefApp et n'en crée pas.
    const [organizationPath, { lastName, firstName, fullName }] =
      await Promise.all([
        getOrganizationPathFromMaia(email),
        getFullNameFromMaia(email),
      ]);

    let organizationId: string | null = null;
    if (organizationPath) {
      const { organization } =
        await this.findOrCreateOrganizationFromPath(organizationPath);
      organizationId = organization.id;
    }

    return { organizationId, organizationPath, lastName, firstName, fullName };
  }

  async syncOrganizationFromMaia(userId: string, requestor: Requestor) {
    // #2374 : un admin scopé ne peut re-synchroniser que les utilisateurs de son périmètre (même
    // règle de périmètre que le blocage). La valeur écrite vient de MAIA, mais déclencher la
    // réécriture d'une organisation choisie manuellement doit rester dans le périmètre.
    await this.scopedPermissionService.assertCanBlock(userId, requestor);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true },
    });

    if (!user) {
      throw new NotFoundException(USER_NOT_FOUND);
    }

    return this.syncOrganizationFromMaiaForUser(user);
  }

  private async syncOrganizationFromMaiaForUser(user: {
    id: string;
    email: string;
  }) {
    const organizationPath = await getOrganizationPathFromMaia(user.email);

    if (!organizationPath) {
      throw new NotFoundException({
        code: "MAIA_ORGANIZATION_NOT_FOUND",
        message: "No organization was found in MAIA for this user.",
      });
    }

    const { organization } =
      await this.findOrCreateOrganizationFromPath(organizationPath);

    return this.prisma.user.update({
      where: { id: user.id },
      data: { organizationId: organization.id },
    });
  }

  async syncOrganizationsFromMaia(dto: SyncOrganizationsDto) {
    const onlyMissing = dto.onlyMissing ?? true;

    const users = await this.prisma.user.findMany({
      where: onlyMissing ? { organizationId: null } : undefined,
      select: {
        id: true,
        email: true,
      },
      orderBy: { id: "asc" },
    });

    const summary = {
      processed: users.length,
      synced: 0,
      notFound: 0,
      failed: 0,
    };
    for (const user of users) {
      try {
        const organizationPath = await getOrganizationPathFromMaia(user.email);

        if (!organizationPath) {
          summary.notFound++;
          continue;
        }

        const { organization } =
          await this.findOrCreateOrganizationFromPath(organizationPath);

        await this.prisma.user.update({
          where: { id: user.id },
          data: { organizationId: organization.id },
        });
        summary.synced++;
      } catch (error) {
        summary.failed++;
        this.logger.error(
          `[MAIA] Échec de synchronisation pour l'utilisateur ${user.id}.`,
          error,
        );
      }
    }
    this.logger.log(
      `[MAIA] Synchronisation terminée : ${JSON.stringify(summary)}`,
    );
    return summary;
  }

  startSyncOrganizationsFromMaiaInBackground(
    dto: SyncOrganizationsDto,
    requestor: Requestor,
  ) {
    // #2374 : la synchronisation batch réécrit potentiellement TOUS les utilisateurs — elle est
    // réservée aux administrateurs globaux (non scopés).
    if (requestor.scopeOrganization) {
      throw new ForbiddenException({
        code: "MAIA_GLOBAL_SYNC_FORBIDDEN",
        message:
          "Global synchronization from MAIA is restricted to administrators without a scope.",
      });
    }
    const onlyMissing = dto.onlyMissing ?? true;

    void this.syncOrganizationsFromMaia({ onlyMissing }).catch((error) => {
      this.logger.error(
        "[MAIA] Échec du lancement de la synchronisation.",
        error,
      );
    });

    return {
      status: "queued" as const,
      message: "Tâche de synchronisation MAIA lancée.",
    };
  }

  private async findOrCreateOrganizationFromPath(path: string) {
    // 1. Lookup prioritaire via la table des overrides MAIA
    const orgFromOverride =
      await this.organizationMaiaReferencesService.findOrganizationByMaiaRef(
        path,
      );
    if (orgFromOverride) {
      return { organization: orgFromOverride, created: false };
    }

    // 2. Sinon on utilise le path tel quel
    const existingOrg = await this.prisma.organization.findFirst({
      where: { path },
      select: { id: true },
    });
    if (existingOrg) {
      return {
        organization: existingOrg,
        created: false,
      };
    }

    const newOrg = await this.prisma.organization.create({
      data: {
        path,
      },
      select: { id: true },
    });
    return { organization: newOrg, created: true };
  }
}
