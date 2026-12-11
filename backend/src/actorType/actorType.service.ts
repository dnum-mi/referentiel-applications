import { defaultEditablePermissions } from "src/roleType/initial-role-permissions";
import {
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
import { PrismaService } from "src/prisma/prisma.service";
import { ActorTypeFiltersDto } from "./dto/actor-type-filters.dto";
import { AppPermsMatrixHistoryDto } from "./dto/app-perms-matrix-history.dto";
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
  public async findAll({
    includeSystem,
    ...pagination
  }: ActorTypeFiltersDto): Promise<PaginatedResponseDto<ActorType>> {
    return super.findAll({
      ...pagination,
      where: includeSystem ? {} : { isDefault: false },
    });
  }

  public async create(data: CreateActorTypeDto): Promise<ActorType> {
    try {
      return await this.prisma.actorType.create({
        data: {
          code: data.code,
          label: data.label,
          description: data.description,
          roleType: { connect: { id: data.roleTypeId } },
        },
      });
    } catch (error) {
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
    }
  }

  // Le type système et les types utilisés restent nécessaires à la résolution
  // des droits ; supprimer un type utilisé ne doit jamais détacher ses acteurs.
  public async delete(id: string): Promise<ActorType> {
    const actorType = await this.findOne(id);
    if (actorType.isDefault) {
      throw new BadRequestException({
        code: "DEFAULT_ACTOR_TYPE_REQUIRED",
        message:
          "The default actor type is required for users without an actor assignment.",
      });
    }
    if (await this.prisma.actor.count({ where: { actorTypeId: id } })) {
      throw new ConflictException(ACTOR_TYPE_IN_USE);
    }

    try {
      return await super.delete(id);
    } catch (error) {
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
    }
  }

  public async getPermsMatrix(): Promise<AppPermsDto[]> {
    const types = await this.prisma.actorType.findMany({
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

  public async updatePermsMatrix(
    matrix: AppPermsDto[],
    requestorId: string,
  ): Promise<AppPermsDto[]> {
    const oldMatrix = await this.getPermsMatrix();
    const actorTypes = await this.prisma.actorType.findMany();
    const actorTypeMap = new Map(actorTypes.map((at) => [at.id, at]));

    const editable: AppPermsDto[] = [];
    const changeLines: string[] = [];
    for (const perm of matrix) {
      const oldPerm = oldMatrix.find((p) => p.actorTypeId === perm.actorTypeId);
      const actorType = actorTypeMap.get(perm.actorTypeId);
      const permChanges = oldPerm ? permissionChanges(oldPerm, perm) : [];
      if (actorType?.roleTypeId) {
        if (permChanges.length)
          throw new ConflictException(
            "Modifiez les permissions depuis le type de rôle associé.",
          );
        continue;
      }
      editable.push(perm);
      const label = actorType?.label ?? perm.actorTypeId;
      if (permChanges.length > 0) {
        changeLines.push(
          `<b>Type d'acteur ${escapeHtml(label)} :</b>\n${permChanges.map((c) => `\t• ${c}`).join("\n")}`,
        );
      }
    }

    await this.prisma.$transaction([
      ...editable.map(({ actorTypeId, ...data }) =>
        this.prisma.appPermissions.update({
          where: { actorTypeId, actorType: { roleTypeId: null } },
          data,
        }),
      ),
      ...(changeLines.length
        ? [
            this.prisma.metadata.create({
              data: {
                createdById: requestorId,
                action: "update",
                description: [
                  MATRIX_HISTORY_DESCRIPTION_PREFIX,
                  ...changeLines,
                ].join("\n"),
              },
            }),
          ]
        : []),
    ]);

    return this.getPermsMatrix();
  }

  public async getPermsMatrixHistory(): Promise<AppPermsMatrixHistoryDto[]> {
    const logs = await this.prisma.metadata.findMany({
      where: {
        applicationId: null,
        action: "update",
        description: { startsWith: MATRIX_HISTORY_DESCRIPTION_PREFIX },
      },
      orderBy: { createdAt: "desc" },
      include: { createdBy: { select: { email: true } } },
    });

    return logs.map((log) => ({
      id: log.id,
      createdAt: log.createdAt,
      // Compat entrées existantes : avant ce fix la mise en avant était en markdown (`**texte**`),
      // remplacé depuis par du <b> directement (rendu en v-html côté front, cf. AppPermsMatrixHistory).
      description: (log.description ?? "").replace(
        /\*\*(.+?)\*\*/g,
        "<b>$1</b>",
      ),
      changedByEmail: log.createdBy?.email ?? null,
    }));
  }
}
