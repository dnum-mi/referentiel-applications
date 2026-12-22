import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Permission, Prisma } from "@prisma/client";
import { CheckPermissions } from "src/common/service/check-permissions.service";
import {
  applicationScopeWhere,
  assertApplicationInScope,
} from "src/common/utils/application-scope";
import { Requestor } from "src/user/entities/user.entity";
import { PrismaService } from "../prisma/prisma.service";
import { CreateReportDto } from "./dto/create-report.dto";
import { ReportFiltersDto, SortByEnum } from "./dto/report-filters.dto";
import { UpdateReportDto } from "./dto/update-report.dto";
const REPORT_NOT_FOUND = {
  code: "REPORT_NOT_FOUND",
  message: "Report not found.",
};

// Les signalements généraux ne sont rattachés à aucune fiche. Pour les
// autres, appliquer le périmètre avant recherche, comptage et pagination.
function reportScopeWhere(
  requestor: Requestor,
): Prisma.ReportWhereInput | undefined {
  const scope = applicationScopeWhere(requestor);
  if (scope) return { OR: [{ applicationId: null }, { application: scope }] };
}

@Injectable()
export class ReportsService {
  constructor(
    protected readonly prisma: PrismaService,
    private readonly checkPermissions: CheckPermissions,
  ) {}

  /**
   * Crée un nouveau signalement.
   * @param data Les données nécessaires pour créer le signalement.
   * @returns Le signalement créé.
   */
  public async create(
    data: CreateReportDto,
    requestor: Requestor,
    applicationId?: string,
  ) {
    const hasPostPerm = await this.checkPermissions.can(
      [Permission.ReportPost],
      requestor,
      applicationId,
    );
    if (applicationId) {
      await assertApplicationInScope(this.prisma, requestor, applicationId);
      if (!hasPostPerm) {
        throw new ForbiddenException({
          code: "APPLICATION_REPORT_FORBIDDEN",
          message:
            "You do not have permission to create a report for this application.",
        });
      }
    } else if (
      !(await this.checkPermissions.can(
        [Permission.CreateGlobalReport],
        requestor,
      ))
    ) {
      throw new ForbiddenException({
        code: "REPORT_FORBIDDEN",
        message: "You do not have permission to create a report.",
      });
    }

    return this.prisma.report.create({
      data: {
        ...(applicationId && {
          application: {
            connect: { id: applicationId },
          },
        }),
        notifier: {
          connect: { id: requestor.id },
        },
        description: data.description,
      },
      include: { application: true, notifier: true, impersonator: true },
    });
  }

  /**
   * Récupère tous les signalements.
   * @returns Un tableau de signalements.
   */
  async findAll(
    requestor: Requestor,
    filters: ReportFiltersDto,
    applicationId?: string,
  ) {
    const {
      searchReport,
      sortBy = "date",
      order = "asc",
      page = 0,
      limit = 15,
      all,
    } = filters;

    // Controle des permissions
    const hasApplicationReadPerms = await this.checkPermissions.can(
      [Permission.ReportRead],
      requestor,
    );

    const where: { AND: Prisma.ReportWhereInput[] } = { AND: [] };

    const scope = reportScopeWhere(requestor);
    if (scope) where.AND.push(scope);
    if (!hasApplicationReadPerms || !all) {
      where.AND.push({ notifierId: { equals: requestor.id } });
    }
    if (applicationId) {
      where.AND.push({ applicationId: { equals: applicationId } });
    }

    if (searchReport) {
      where.AND.push({
        OR: [
          {
            application: {
              label: {
                contains: searchReport,
                mode: "insensitive" as const,
              },
            },
          },
          {
            description: {
              contains: searchReport,
              mode: "insensitive" as const,
            },
          },
          {
            notifier: {
              email: {
                contains: searchReport,
                mode: "insensitive" as const,
              },
            },
          },
        ],
      });
    }

    const sortOptions: Record<
      keyof typeof SortByEnum,
      Prisma.ReportOrderByWithRelationInput
    > = {
      application: { application: { label: order } },
      description: { description: order },
      date: { createdAt: order },
      status: { status: order },
      notifier: { notifier: { email: order } },
      notes: { notes: order },
    };

    const orderBy = sortOptions[sortBy];

    return this.prisma.report.paginate({
      where,
      orderBy,
      page,
      pageSize: limit,
      include: {
        history: true,
        application: true,
        notifier: true,
        impersonator: true,
      },
    });
  }

  /**
   * Récupère un signalement par son ID.
   * @param id L'identifiant du signalement.
   * @returns Le signalement trouvé.
   * @throws NotFoundException Si le signalement n'est pas trouvé.
   */
  async findOne(id: string, requestor: Requestor, applicationId: string) {
    const hasApplicationReadPerms = await this.checkPermissions.can(
      [Permission.ReportRead, Permission.ReportManage],
      requestor,
    );

    const where: Prisma.ReportWhereUniqueInput = {
      id,
      applicationId,
      application: applicationScopeWhere(requestor),
      ...(hasApplicationReadPerms ? {} : { notifierId: requestor.id }),
    };

    const report = await this.prisma.report.findUnique({
      where,
      include: {
        history: true,
        application: true,
        notifier: true,
        impersonator: true,
      },
    });
    if (!report) {
      throw new NotFoundException(REPORT_NOT_FOUND);
    }

    return report;
  }

  // #2367 : l'identifiant de la fiche dans l'URL doit correspondre au
  // signalement. Sur /reports/:id, seul le périmètre restreint les fiches.
  private async writableReportWhere(
    id: string,
    requestor: Requestor,
    applicationId?: string,
  ): Promise<Prisma.ReportWhereUniqueInput> {
    const scope = reportScopeWhere(requestor);
    const where = { ...scope, id, applicationId };
    if (applicationId || scope) {
      const report = await this.prisma.report.findUnique({
        where,
        select: { id: true },
      });
      if (!report) throw new NotFoundException(REPORT_NOT_FOUND);
    }
    return where;
  }

  async update(
    id: string,
    data: UpdateReportDto,
    requestor: Requestor,
    applicationId?: string,
  ) {
    return this.prisma.report.update({
      where: await this.writableReportWhere(id, requestor, applicationId),
      data,
      include: {
        notifier: true,
        application: true,
        impersonator: true,
      },
    });
  }

  async delete(id: string, requestor: Requestor, applicationId: string) {
    return this.prisma.report.delete({
      where: await this.writableReportWhere(id, requestor, applicationId),
    });
  }
}
