import { createHash } from "node:crypto";
import { forEachInSeries } from "src/common/utils/for-each-in-series";
import type {
  RoleMatrixRowDto,
  UpdateRoleMatrixDto,
} from "./dto/role-matrix.dto";
import {
  auditObject,
  escapeHtml,
  permissionLine,
  roleChanges,
  roleSnapshot,
  MATRIX_HISTORY_DESCRIPTION_PREFIX,
  permissionChanges,
} from "./permission-history";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "src/prisma/prisma.service";
import { CreateRoleTypeDto } from "./dto/create-role-type.dto";
import { UpdateRoleTypeDto } from "./dto/update-role-type.dto";
import {
  UpdateRolePermissionsDto,
  RoleTypeDetailDto,
  RoleTypeSummaryDto,
} from "./dto/role-type.dto";
import {
  defaultEditablePermissions,
  initialRolePermissions,
} from "./initial-role-permissions";

const ROLE_TYPE_NOT_FOUND = {
  code: "ROLE_TYPE_NOT_FOUND",
  message: "Role type not found.",
};

const DUPLICATE_ROLE_TYPE_CODE = {
  code: "DUPLICATE_ROLE_TYPE_CODE",
  message: "A role type with this code already exists.",
};

const ROLE_TYPE_DETAIL_INCLUDE = {
  permissions: {
    omit: {
      roleTypeId: true,
      AppWritePriority: true,
    },
  },
  actorTypes: {
    select: {
      id: true,
      code: true,
      label: true,
      isDefault: true,
    },
    orderBy: [{ label: "asc" }, { code: "asc" }, { id: "asc" }],
  },
  _count: {
    select: { actorTypes: true },
  },
} satisfies Prisma.RoleTypeInclude;

type RoleTypeWithDetail = Prisma.RoleTypeGetPayload<{
  include: typeof ROLE_TYPE_DETAIL_INCLUDE;
}>;

function mapToRoleTypeDetailDto(role: RoleTypeWithDetail): RoleTypeDetailDto {
  return {
    id: role.id,
    code: role.code,
    label: role.label,
    description: role.description,
    isSystem: role.isSystem,
    actorTypesCount: role._count.actorTypes,
    permissions: role.permissions ?? defaultEditablePermissions,
    actorTypes: role.actorTypes,
  };
}

function matrixRow(detail: RoleTypeDetailDto): RoleMatrixRowDto {
  const { id, label, code, permissions, actorTypes } = detail;
  const revision = createHash("sha256")
    .update(JSON.stringify([id, label, code, permissions, actorTypes]))
    .digest("hex");
  return { ...detail, revision };
}

@Injectable()
export class RoleTypeService {
  constructor(private readonly prisma: PrismaService) {}

  public async findAll(): Promise<RoleTypeSummaryDto[]> {
    const roles = await this.prisma.roleType.findMany({
      orderBy: [{ label: "asc" }, { code: "asc" }],
      include: {
        _count: {
          select: { actorTypes: true },
        },
      },
    });

    return roles.map((role) => ({
      id: role.id,
      code: role.code,
      label: role.label,
      description: role.description,
      isSystem: role.isSystem,
      actorTypesCount: role._count.actorTypes,
    }));
  }

  public async getMatrix(): Promise<RoleMatrixRowDto[]> {
    const roles = await this.prisma.roleType.findMany({
      orderBy: [{ label: "asc" }, { code: "asc" }],
      include: ROLE_TYPE_DETAIL_INCLUDE,
    });
    return roles.map((role) => matrixRow(mapToRoleTypeDetailDto(role)));
  }

  public updateMatrix({ changes }: UpdateRoleMatrixDto, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const ids = changes.map(({ roleTypeId }) => roleTypeId);
      // Ordre commun aux lots concurrents. Le verrou parent bloque les nouveaux
      // rattachements par clé étrangère, celui des types bloque les départs.
      await tx.$queryRaw`SELECT id FROM "RoleType" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "ActorType" WHERE "roleTypeId" IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
      const roles = await tx.roleType.findMany({
        where: { id: { in: ids } },
        include: ROLE_TYPE_DETAIL_INCLUDE,
      });
      const current = new Map(
        roles.map((role) => [role.id, mapToRoleTypeDetailDto(role)]),
      );
      const updated: RoleMatrixRowDto[] = [];
      await forEachInSeries(
        changes,
        async ({ roleTypeId, permissions, revision }) => {
          const detail = current.get(roleTypeId);
          if (!detail || matrixRow(detail).revision !== revision) {
            throw new ConflictException({
              code: "ROLE_MATRIX_STALE",
              message:
                "Les droits ou les types d’acteurs ont changé. Vérifiez le nouvel aperçu.",
            });
          }
          const result = await this.applyPermissions(
            tx,
            detail,
            permissions,
            userId,
          );
          updated.push(matrixRow(result));
        },
      );
      return updated;
    });
  }

  public async findOne(id: string): Promise<RoleTypeDetailDto> {
    const role = await this.prisma.roleType.findUnique({
      where: { id },
      include: ROLE_TYPE_DETAIL_INCLUDE,
    });

    if (!role) {
      throw new NotFoundException(ROLE_TYPE_NOT_FOUND);
    }

    return mapToRoleTypeDetailDto(role);
  }

  public updatePermissions(
    id: string,
    patch: UpdateRolePermissionsDto,
    userId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Sérialise la lecture avant/après, même si le rôle n’a pas encore de matrice.
      await tx.$queryRaw`SELECT id FROM "RoleType" WHERE id = ${id} FOR UPDATE`;
      const role = await tx.roleType.findUnique({
        where: { id },
        include: ROLE_TYPE_DETAIL_INCLUDE,
      });
      if (!role) throw new NotFoundException(ROLE_TYPE_NOT_FOUND);
      return this.applyPermissions(
        tx,
        mapToRoleTypeDetailDto(role),
        patch,
        userId,
      );
    });
  }

  private async applyPermissions(
    tx: Pick<PrismaService, "rolePermissions" | "metadata">,
    detail: RoleTypeDetailDto,
    patch: UpdateRolePermissionsDto,
    userId: string,
  ): Promise<RoleTypeDetailDto> {
    const { id } = detail;
    const next = { ...detail.permissions, ...patch };
    const changes = permissionChanges(detail.permissions, next);
    if (!changes.length) return detail;

    for (const domain of [
      "App",
      "Actor",
      "Compliance",
      "Hosting",
      "Data",
      "Technology",
      "Relation",
      "Link",
    ] as const) {
      const read = `${domain}Read` as const;
      const write = `${domain}Write` as const;
      if (
        next[read] === detail.permissions[read] &&
        next[write] === detail.permissions[write]
      )
        continue;
      if (
        !next[read] &&
        (next[write] || domain === "App" || domain === "Data")
      ) {
        throw new BadRequestException(
          `La lecture est requise pour le domaine ${domain}.`,
        );
      }
    }
    const reportsChanged = (
      ["ReportRead", "ReportPost", "ReportManage"] as const
    ).some((field) => next[field] !== detail.permissions[field]);
    if (
      reportsChanged &&
      next.ReportManage &&
      (!next.ReportRead || !next.ReportPost)
    ) {
      throw new BadRequestException(
        "La gestion des signalements nécessite la lecture et la publication.",
      );
    }
    await tx.rolePermissions.upsert({
      where: { roleTypeId: id },
      update: patch,
      create: { roleTypeId: id, ...patch },
    });
    await tx.metadata.create({
      data: {
        createdById: userId,
        action: "update",
        permissionAudit: {
          operation: "rolePermissions",
          objects: [auditObject(detail, changes)],
        },
        description: [
          MATRIX_HISTORY_DESCRIPTION_PREFIX,
          `<b>Type de rôle ${escapeHtml(detail.label)} (${escapeHtml(detail.code)}) :</b>`,
          ...changes.map(permissionLine),
        ].join("\n"),
      },
    });
    return { ...detail, permissions: next };
  }

  public async remove(id: string, userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // La clé étrangère empêche tout nouveau rattachement pendant ce verrou.
      await tx.$queryRaw`SELECT id FROM "RoleType" WHERE id = ${id} FOR UPDATE`;
      const role = await tx.roleType.findUnique({
        where: { id },
        include: {
          permissions: { omit: { roleTypeId: true } },
          actorTypes: {
            select: { id: true, code: true, label: true },
            orderBy: ROLE_TYPE_DETAIL_INCLUDE.actorTypes.orderBy,
          },
        },
      });
      if (!role) throw new NotFoundException(ROLE_TYPE_NOT_FOUND);
      if (role.isSystem)
        throw new ConflictException({
          code: "ROLE_TYPE_SYSTEM",
          message: "System role types cannot be deleted.",
          params: { actorTypes: role.actorTypes },
        });
      if (role.actorTypes.length)
        throw new ConflictException({
          code: "ROLE_TYPE_IN_USE",
          message: "Associated actor types prevented deletion.",
          params: { actorTypes: role.actorTypes },
        });
      await tx.roleType.delete({ where: { id } });
      await tx.metadata.create({
        data: {
          action: "delete",
          createdById: userId,
          description: `Suppression du rôle ${escapeHtml(role.code)}`,
          permissionAudit: roleSnapshot(
            role,
            role.permissions ?? initialRolePermissions,
            "roleDeleted",
          ),
        },
      });
    });
  }

  public update(
    id: string,
    dto: UpdateRoleTypeDto,
    requestorId: string,
  ): Promise<RoleTypeDetailDto> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "RoleType" WHERE id = ${id} FOR UPDATE`;
      const before = await tx.roleType.findUnique({ where: { id } });
      if (!before) throw new NotFoundException(ROLE_TYPE_NOT_FOUND);

      const updated = await tx.roleType.update({
        where: { id },
        data: {
          label: dto.label,
          description:
            dto.description === undefined
              ? undefined
              : dto.description?.trim() || null,
        },
        include: ROLE_TYPE_DETAIL_INCLUDE,
      });
      const changes = roleChanges(before, updated);
      if (changes.length) {
        await tx.metadata.create({
          data: {
            action: "update",
            createdById: requestorId,
            description: `Modification du rôle ${escapeHtml(before.code)} (${id})`,
            permissionAudit: {
              operation: "roleUpdated",
              objects: [auditObject(updated, changes)],
            },
          },
        });
      }
      return mapToRoleTypeDetailDto(updated);
    });
  }

  public async create(
    dto: CreateRoleTypeDto,
    userId: string,
  ): Promise<RoleTypeDetailDto> {
    const existing = await this.prisma.roleType.findFirst({
      where: {
        code: {
          equals: dto.code,
          mode: "insensitive",
        },
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException(DUPLICATE_ROLE_TYPE_CODE);
    }

    const description = dto.description?.trim() || null;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.roleType.create({
          data: {
            code: dto.code,
            label: dto.label,
            description,
            permissions: {
              create: initialRolePermissions,
            },
          },
          include: ROLE_TYPE_DETAIL_INCLUDE,
        });

        await tx.metadata.create({
          data: {
            action: "add",
            createdById: userId,
            description: `Création du rôle ${escapeHtml(created.code)}`,
            permissionAudit: roleSnapshot(
              created,
              initialRolePermissions,
              "roleCreated",
            ),
          },
        });
        return mapToRoleTypeDetailDto(created);
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException(DUPLICATE_ROLE_TYPE_CODE);
      }
      throw error;
    }
  }
}
