import { defaultEditablePermissions } from "src/roleType/initial-role-permissions";
import {
  assignmentAudit,
  auditObject,
  legacyRoleAudit,
  LEGACY_ROLE_PREFIX,
  permissionLine,
  escapeHtml,
  MATRIX_HISTORY_DESCRIPTION_PREFIX,
  permissionChanges,
} from "src/roleType/permission-history";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ActorType, Prisma } from "@prisma/client";
import { BaseService } from "src/common/base.service";
import { PaginatedResponseDto } from "src/common/dto";
import { forEachInSeries } from "src/common/utils/for-each-in-series";
import type { ServiceOptions } from "src/common/utils/types";
import { PrismaService } from "src/prisma/prisma.service";
import { ActorTypeFiltersDto } from "./dto/actor-type-filters.dto";
import {
  AppPermsMatrixHistoryDto,
  PermissionAuditDto,
} from "./dto/app-perms-matrix-history.dto";
import { AppPermsDto } from "./dto/app-perms-matrix.dto";
import { CreateActorTypeDto } from "./dto/actorType.dto";
import { InheritedPermissionsDto } from "./dto/inherited-permissions.dto";
const ACTOR_TYPE_IN_USE = {
  code: "ACTOR_TYPE_IN_USE",
  message:
    "Reassign or remove the associated actors before deleting this actor type.",
};

@Injectable()
export class ActorTypeService extends BaseService<
  ActorType,
  PrismaService["actorType"]
> {
  constructor(prisma: PrismaService) {
    super(prisma.actorType, prisma);
  }

  // Surcharge de BaseService.findAll : exclut par défaut le type d'acteur système (isDefault),
  // non assignable à un acteur réel (cf. `includeSystem`, utilisé par la matrice des permissions
  // qui a besoin de tous les types, système compris, pour résoudre les libellés des lignes).
  public findAll({
    includeSystem,
    ...pagination
  }: ActorTypeFiltersDto): Promise<PaginatedResponseDto<ActorType>> {
    return super.findAll({
      ...pagination,
      where: includeSystem ? {} : { isDefault: false },
    });
  }

  public createWithRole(
    data: CreateActorTypeDto,
    userId: string,
  ): Promise<ActorType> {
    return this.prisma.$transaction(async (tx) => {
      const { roleType, ...actorType } = await tx.actorType
        .create({
          include: { roleType: true },
          data: {
            code: data.code,
            label: data.label,
            description: data.description,
            roleType: { connect: { id: data.roleTypeId } },
          },
        })
        .catch((error) => {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            ["P2025", "P2003"].includes(error.code)
          ) {
            throw new BadRequestException({
              code: "ROLE_TYPE_NOT_FOUND",
              message: "The selected role type does not exist.",
            });
          }
          throw error;
        });
      await tx.metadata.create({
        data: {
          action: "add",
          createdById: userId,
          description: `Rattachement initial du type d’acteur ${escapeHtml(actorType.label)}`,
          permissionAudit: assignmentAudit(actorType, null, roleType!),
        },
      });
      return actorType;
    });
  }

  // Le type système et les types utilisés restent nécessaires à la résolution
  // des droits ; supprimer un type utilisé ne doit jamais détacher ses acteurs.
  public delete(
    id: string,
    {
      userId,
    }: ServiceOptions<ActorType, PrismaService["actorType"]> & {
      userId: string;
    },
  ): Promise<ActorType> {
    return this.prisma.$transaction((tx) =>
      this.deleteInTransaction(tx, id, userId),
    );
  }

  async deleteInTransaction(
    tx: Pick<PrismaService, "actorType" | "metadata" | "$queryRaw">,
    id: string,
    userId: string,
  ) {
    // Figer le rattachement avant de lire l'ancien rôle à journaliser.
    await tx.$queryRaw`SELECT id FROM "ActorType" WHERE id = ${id} FOR UPDATE`;
    const current = await tx.actorType.findUnique({
      where: { id },
      include: { roleType: true, _count: { select: { actors: true } } },
    });
    if (!current)
      throw new NotFoundException({
        code: "RESOURCE_NOT_FOUND",
        message: "The requested resource was not found.",
      });
    if (current.isDefault) {
      throw new BadRequestException({
        code: "DEFAULT_ACTOR_TYPE_REQUIRED",
        message:
          "The default actor type is required for users without an actor assignment.",
      });
    }
    if (current._count.actors) throw new ConflictException(ACTOR_TYPE_IN_USE);

    const deleted = await tx.actorType
      .delete({ where: { id } })
      .catch((error) => {
        // La FK restrictive couvre aussi un acteur rattaché après le contrôle.
        // PostgreSQL 18 renvoie SQLSTATE 23001 pour RESTRICT ; Prisma 6 ne le
        // normalise pas en P2003. Limiter ce repli à la contrainte des acteurs.
        const isActorRestriction =
          error instanceof Prisma.PrismaClientUnknownRequestError &&
          error.message.includes('PostgresError { code: "23001"') &&
          /\bActor_actorTypeId_fkey\b/.test(error.message);
        if (
          (error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2003") ||
          isActorRestriction
        ) {
          throw new ConflictException(ACTOR_TYPE_IN_USE);
        }
        throw error;
      });
    if (current.roleType) {
      await tx.metadata.create({
        data: {
          action: "delete",
          createdById: userId,
          description: `Fin du rattachement du type d’acteur ${escapeHtml(deleted.label)} au rôle ${escapeHtml(current.roleType.label)}`,
          permissionAudit: assignmentAudit(deleted, current.roleType, null),
        },
      });
    }
    return deleted;
  }

  public async getPermsMatrix(
    tx: Pick<PrismaService, "actorType"> = this.prisma,
  ): Promise<AppPermsDto[]> {
    const types = await tx.actorType.findMany({
      select: {
        id: true,
        roleType: {
          select: {
            permissions: { omit: { AppWritePriority: true, roleTypeId: true } },
          },
        },
        appPermissions: { omit: { AppWritePriority: true } },
      },
    });
    return types.flatMap(({ id, roleType, appPermissions }) =>
      roleType
        ? [
            {
              actorTypeId: id,
              ...(roleType.permissions ?? defaultEditablePermissions),
            },
          ]
        : appPermissions,
    );
  }

  public async getInheritedPermissions(
    id: string,
  ): Promise<InheritedPermissionsDto> {
    const detail = await this.prisma.actorType.findUnique({
      where: { id },
      include: {
        roleType: { include: { permissions: true } },
        appPermissions: true,
      },
    });
    if (!detail)
      throw new NotFoundException({
        code: "RESOURCE_NOT_FOUND",
        message: "The requested resource was not found.",
      });
    const matrix = detail.roleTypeId
      ? detail.roleType?.permissions
      : detail.appPermissions[0];
    const permissions: InheritedPermissionsDto["permissions"] = {
      ...defaultEditablePermissions,
    };
    for (const key of Object.keys(
      defaultEditablePermissions,
    ) as (keyof typeof defaultEditablePermissions)[]) {
      permissions[key] = matrix?.[key] ?? false;
    }
    return {
      role: detail.roleType && {
        id: detail.roleType.id,
        code: detail.roleType.code,
        label: detail.roleType.label,
      },
      source: detail.roleTypeId ? "role" : "legacy",
      permissions,
    };
  }

  public updatePermsMatrix(
    matrix: AppPermsDto[],
    requestorId: string,
  ): Promise<AppPermsDto[]> {
    return this.prisma.$transaction(
      async (tx) => {
        const oldMatrix = await this.getPermsMatrix(tx);
        const actorTypes = await tx.actorType.findMany({
          select: { id: true, code: true, label: true, roleTypeId: true },
        });
        const actorTypeMap = new Map(actorTypes.map((at) => [at.id, at]));

        const objects: ReturnType<typeof auditObject>[] = [];
        const changeLines: string[] = [];
        const finalRows = new Map(matrix.map((row) => [row.actorTypeId, row]));
        await forEachInSeries(finalRows.values(), async (perm) => {
          const oldPerm = oldMatrix.find(
            (p) => p.actorTypeId === perm.actorTypeId,
          );
          const actorType = actorTypeMap.get(perm.actorTypeId);
          const permChanges = oldPerm ? permissionChanges(oldPerm, perm) : [];
          if (oldPerm && !permChanges.length) return;
          if (actorType?.roleTypeId)
            throw new ConflictException(
              "Modifiez les permissions depuis le type de rôle associé.",
            );
          const { actorTypeId, ...data } = perm;
          await tx.appPermissions.update({
            where: { actorTypeId, actorType: { roleTypeId: null } },
            data,
          });
          const label = actorType?.label ?? perm.actorTypeId;
          if (permChanges.length > 0) {
            objects.push(
              auditObject(
                { id: perm.actorTypeId, code: actorType?.code ?? null, label },
                permChanges,
              ),
            );
            changeLines.push(
              `<b>Type d'acteur ${escapeHtml(label)} :</b>`,
              ...permChanges.map((change) => `\t• ${permissionLine(change)}`),
            );
          }
        });

        if (objects.length) {
          await tx.metadata.create({
            data: {
              action: "update",
              createdById: requestorId,
              description: [
                MATRIX_HISTORY_DESCRIPTION_PREFIX,
                ...changeLines,
              ].join("\n"),
              permissionAudit: { operation: "actorPermissions", objects },
            },
          });
        }
        return this.getPermsMatrix(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  public async getPermsMatrixHistory(): Promise<AppPermsMatrixHistoryDto[]> {
    const logs = await this.prisma.metadata.findMany({
      where: {
        applicationId: null,
        OR: [
          { permissionAudit: { not: Prisma.DbNull } },
          {
            action: "update",
            description: { startsWith: MATRIX_HISTORY_DESCRIPTION_PREFIX },
          },
          { action: "update", description: { startsWith: LEGACY_ROLE_PREFIX } },
        ],
      },
      orderBy: { createdAt: "desc" },
      include: {
        createdBy: { select: { email: true } },
        impersonator: { select: { email: true } },
      },
    });

    return logs.map((log) => ({
      id: log.id,
      createdAt: log.createdAt,
      // Préserve le format historique de la description pour les clients existants.
      description: (log.description ?? "").replace(
        /\*\*(.+?)\*\*/g,
        "<b>$1</b>",
      ),
      details:
        (log.permissionAudit as unknown as PermissionAuditDto | null) ??
        legacyRoleAudit(log.description ?? ""),
      impersonatorEmail: log.impersonator?.email,
      changedByEmail: log.createdBy?.email ?? null,
    }));
  }
}
