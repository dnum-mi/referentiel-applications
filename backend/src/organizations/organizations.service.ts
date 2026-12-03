import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Organization, Roles } from "@prisma/client";
import { BaseService } from "src/common/base.service";
import { PaginatedResponseDto } from "src/common/dto";
import { PrismaService } from "src/prisma/prisma.service";
import { OrganizationFilterDto } from "./dto/filters.dto";
import {
  CreateOrganizationDto,
  OrganizationDto,
  OrganizationScopedAdminDto,
} from "./dto/organizations.dto";
import { PrismaQueryBuilder } from "./prisma-query-builder.service";

@Injectable()
export class OrganizationsService extends BaseService<
  Organization,
  PrismaService["organization"]
> {
  constructor(
    prisma: PrismaService,
    private readonly queryBuilder: PrismaQueryBuilder,
  ) {
    super(prisma.organization, prisma);
  }

  async create(data: CreateOrganizationDto): Promise<Organization> {
    await this.assertBusinessDivisionExists(data.businessDivisionId);
    const newOrg = await super.create(data);
    return newOrg;
  }

  async find(
    filters: OrganizationFilterDto,
  ): Promise<PaginatedResponseDto<OrganizationDto>> {
    const { page, pageSize, order = "asc" } = filters;
    const sortBy = filters.sortBy === "sigle" ? "sigle" : "path";
    const where = this.queryBuilder.buildSearchWhere(filters);
    return this.findAll({
      where,
      page,
      pageSize,
      orderBy: [{ [sortBy]: order }, { id: "asc" }],
      include: {
        maiaReferences: true,
        businessDivision: true,
      },
    });
  }

  async findOneWithReferences(id: string) {
    return this.findOne(id, {
      maiaReferences: true,
      businessDivision: true,
    });
  }

  /**
   * Administrateurs dont le périmètre est cette organisation : sa suppression leur retire ce
   * périmètre (FK `ON DELETE SET NULL`) et en fait des administrateurs globaux.
   */
  async findScopedAdmins(id: string): Promise<OrganizationScopedAdminDto[]> {
    await this.findOne(id);
    return this.prisma.user.findMany({
      where: { scopeOrganizationId: id, role: Roles.ADMIN },
      select: { id: true, email: true },
      orderBy: { email: "asc" },
    });
  }

  async update(
    id: string,
    data: Partial<CreateOrganizationDto>,
  ): Promise<Organization> {
    await this.assertBusinessDivisionExists(data.businessDivisionId);
    const patchedOrg = await super.update(id, data);
    return patchedOrg;
  }

  private async assertBusinessDivisionExists(
    businessDivisionId?: string | null,
  ) {
    if (!businessDivisionId) {
      return;
    }
    const division = await this.prisma.businessDivision.findUnique({
      where: { id: businessDivisionId },
    });
    if (!division) {
      throw new NotFoundException({
        code: "BUSINESS_DIVISION_NOT_FOUND",
        message: "Business division not found.",
      });
    }
  }

  async deleteSafe(id: string, force = false): Promise<void> {
    // #2800 : la FK nullable remettrait le périmètre à null et accorderait des
    // droits globaux. Les comptes doivent être réaffectés explicitement avant
    // suppression, même lorsque le contrôle des organisations filles est forcé.
    const scopedUser = await this.prisma.user.findFirst({
      where: { scopeOrganizationId: id },
      select: { id: true },
    });
    if (scopedUser) {
      throw new ConflictException({
        code: "ORGANIZATION_SCOPE_IN_USE",
        message:
          "Reassign the users scoped to this organization before deleting it.",
      });
    }

    if (!force) {
      // Vérifier si l'organisation a des enfants
      const children = await this.prisma.organization.findMany({
        where: { parentId: id },
      });
      if (children.length > 0) {
        // #2292 : une `Error` brute partait en 500. C'est un refus métier attendu.
        throw new ConflictException({
          code: "ORGANIZATION_HAS_CHILDREN",
          message:
            "Delete the child organizations first or use force deletion.",
        });
      }
    }
    await this.prisma.organization.delete({ where: { id } });
  }
}
