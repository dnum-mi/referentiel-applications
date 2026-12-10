import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "src/prisma/prisma.service";
import { CreateRoleTypeDto } from "./dto/create-role-type.dto";
import { UpdateRoleTypeDto } from "./dto/update-role-type.dto";
import {
  RolePermissionsDto,
  RoleTypeDetailDto,
  RoleTypeSummaryDto,
} from "./dto/role-type.dto";
import { initialRolePermissions } from "./initial-role-permissions";

const ROLE_TYPE_NOT_FOUND = {
  code: "ROLE_TYPE_NOT_FOUND",
  message: "Role type not found.",
};

const DUPLICATE_ROLE_TYPE_CODE = {
  code: "DUPLICATE_ROLE_TYPE_CODE",
  message: "A role type with this code already exists.",
};

const DEFAULT_ROLE_PERMISSIONS_DTO: RolePermissionsDto = {
  AppRead: initialRolePermissions.AppRead,
  AppWrite: initialRolePermissions.AppWrite,
  ActorRead: initialRolePermissions.ActorRead,
  ActorWrite: initialRolePermissions.ActorWrite,
  ComplianceRead: initialRolePermissions.ComplianceRead,
  ComplianceWrite: initialRolePermissions.ComplianceWrite,
  HostingRead: initialRolePermissions.HostingRead,
  HostingWrite: initialRolePermissions.HostingWrite,
  MetadataRead: initialRolePermissions.MetadataRead,
  DataRead: initialRolePermissions.DataRead,
  DataWrite: initialRolePermissions.DataWrite,
  TechnologyRead: initialRolePermissions.TechnologyRead,
  TechnologyWrite: initialRolePermissions.TechnologyWrite,
  RelationRead: initialRolePermissions.RelationRead,
  RelationWrite: initialRolePermissions.RelationWrite,
  LinkRead: initialRolePermissions.LinkRead,
  LinkWrite: initialRolePermissions.LinkWrite,
  ReportRead: initialRolePermissions.ReportRead,
  ReportPost: initialRolePermissions.ReportPost,
  ReportManage: initialRolePermissions.ReportManage,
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
    orderBy: [{ label: "asc" }, { code: "asc" }],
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
    permissions: role.permissions ?? DEFAULT_ROLE_PERMISSIONS_DTO,
    actorTypes: role.actorTypes,
  };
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

  public async remove(id: string): Promise<void> {
    try {
      const { count } = await this.prisma.roleType.deleteMany({
        where: { id, isSystem: false, actorTypes: { none: {} } },
      });
      if (count) return;
    } catch (error) {
      // Un rattachement peut être validé après l'évaluation du filtre de suppression.
      if (
        !(
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2003"
        )
      ) {
        throw error;
      }
    }

    const role = await this.prisma.roleType.findUnique({
      where: { id },
      select: {
        isSystem: true,
        actorTypes: {
          select: { id: true, code: true, label: true },
          orderBy: ROLE_TYPE_DETAIL_INCLUDE.actorTypes.orderBy,
        },
      },
    });
    if (!role) throw new NotFoundException(ROLE_TYPE_NOT_FOUND);
    if (role.isSystem) {
      throw new ConflictException({
        code: "ROLE_TYPE_SYSTEM",
        message: "System role types cannot be deleted.",
      });
    }
    throw new ConflictException({
      code: "ROLE_TYPE_IN_USE",
      message: "Associated actor types prevented deletion.",
      params: { actorTypes: role.actorTypes },
    });
  }

  public async update(
    id: string,
    dto: UpdateRoleTypeDto,
    requestorId: string,
  ): Promise<RoleTypeDetailDto> {
    return this.prisma.$transaction(async (tx) => {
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
      if (
        before.label !== updated.label ||
        before.description !== updated.description
      ) {
        const description = JSON.stringify({
          entity: "RoleType",
          id,
          code: before.code,
          before: { label: before.label, description: before.description },
          after: { label: updated.label, description: updated.description },
        })
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
        await tx.metadata.create({
          data: { action: "update", createdById: requestorId, description },
        });
      }
      return mapToRoleTypeDetailDto(updated);
    });
  }

  public async create(dto: CreateRoleTypeDto): Promise<RoleTypeDetailDto> {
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
      const created = await this.prisma.roleType.create({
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

      return mapToRoleTypeDetailDto(created);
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
