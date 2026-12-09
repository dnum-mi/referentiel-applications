import { Injectable } from "@nestjs/common";
import { ActionLog, Prisma } from "@prisma/client";
import { PaginatedResponseDto } from "src/common/dto";
import { PrismaService } from "src/prisma/prisma.service";
import { ActionLogFiltersDto } from "./dto/action-log.dto";

@Injectable()
export class ActionLogService {
  constructor(private readonly prisma: PrismaService) {}

  public async findAllPaginated(
    filters: ActionLogFiltersDto,
  ): Promise<PaginatedResponseDto<ActionLog>> {
    const where: Prisma.ActionLogWhereInput = {};

    if (filters.createdAtGte || filters.createdAtLte) {
      where.createdAt = {};
      if (filters.createdAtGte) {
        where.createdAt.gte = new Date(filters.createdAtGte);
      }
      if (filters.createdAtLte) {
        where.createdAt.lte = new Date(filters.createdAtLte);
      }
    }

    if (filters.method) {
      where.method = filters.method;
    }

    const userEmail = filters.userEmail?.trim();
    if (userEmail) {
      where.user = {
        email: { equals: userEmail, mode: "insensitive" },
      };
    }

    const impersonatorEmail = filters.impersonatorEmail?.trim();
    if (impersonatorEmail) {
      where.impersonator = {
        email: { equals: impersonatorEmail, mode: "insensitive" },
      };
    }

    if (filters.impersonatedOnly) {
      where.impersonatorId = { not: null };
    }

    const search = filters.search?.trim();
    if (search) {
      where.OR = [
        { path: { contains: search, mode: "insensitive" } },
        {
          user: {
            email: { contains: search, mode: "insensitive" },
          },
        },
        {
          impersonator: {
            email: { contains: search, mode: "insensitive" },
          },
        },
      ];
    }

    const identity = { select: { id: true, email: true } };
    return this.prisma.actionLog.paginate({
      where,
      page: filters.page,
      pageSize: filters.pageSize,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { user: identity, impersonator: identity },
    });
  }
}
