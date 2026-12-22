import { BadRequestException, Injectable } from "@nestjs/common";
import { applicationScopeWhere } from "src/common/utils/application-scope";
import type { Requestor } from "src/user/entities/user.entity";
import { BaseService } from "src/common/base.service";
import { PrismaService } from "src/prisma/prisma.service";
import { PaginatedResponseDto } from "src/common/dto";
import { TagFiltersDto } from "./dto/tag.dto";
import { Tag } from "./entities/tag.entity";
import { PrismaQueryBuilder } from "./prisma-query-builder.service";

@Injectable()
export class TagsService extends BaseService<Tag, PrismaService["tag"]> {
  constructor(
    prisma: PrismaService,
    private readonly queryBuilder: PrismaQueryBuilder,
  ) {
    super(prisma.tag, prisma);
  }

  findAllTags(
    filters: TagFiltersDto,
    requestor: Requestor,
  ): Promise<PaginatedResponseDto<Tag>> {
    const scope = applicationScopeWhere(requestor);
    // Le tri Prisma par popularité utiliserait les liens hors périmètre avant pagination.
    return this.findAll({
      where: this.queryBuilder.buildSearchWhere(filters),
      orderBy:
        scope && !filters.sortBy
          ? { name: "asc" }
          : this.queryBuilder.buildOrderBy(filters),
      page: filters.page,
      pageSize: filters.pageSize,
      include: {
        _count: { select: { applications: scope ? { where: scope } : true } },
      },
    });
  }

  async findByNames(tagNames: string[]): Promise<{ name: string }[]> {
    const normalizedNames = tagNames.map((name) => name.trim().toLowerCase());
    const existingTags = await this.prisma.tag.findMany({
      where: { name: { in: normalizedNames } },
    });

    if (existingTags.length !== normalizedNames.length) {
      const existingNames = new Set(existingTags.map((tag) => tag.name));
      const missingNames = normalizedNames.filter(
        (name) => !existingNames.has(name),
      );

      throw new BadRequestException({
        code: "TAGS_NOT_FOUND",
        message: "Some tags do not exist.",
        tags_inexistant: missingNames,
      });
    }

    return existingTags.map((tag) => ({ name: tag.name }));
  }
}
