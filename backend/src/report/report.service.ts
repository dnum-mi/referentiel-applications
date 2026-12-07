import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Permission, Prisma } from "@prisma/client";
import { CheckPermissions } from "src/common/service/check-permissions.service";
import { Requestor } from "src/user/entities/user.entity";
import { PrismaService } from "../prisma/prisma.service";
import { CreateReportDto } from "./dto/create-report.dto";
import { ReportFiltersDto, SortByEnum } from "./dto/report-filters.dto";
import { UpdateReportDto } from "./dto/update-report.dto";
const REPORT_NOT_FOUND = {
  code: "REPORT_NOT_FOUND",
  message: "Report not found.",
};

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

    if (applicationId) {
      if (!hasApplicationReadPerms || !all) {
        where.AND.push({
          notifierId: {
            equals: requestor.id,
          },
        });
      }

      where.AND.push({
        applicationId: {
          equals: applicationId,
        },
      });
    } else if (!hasApplicationReadPerms || !all) {
      where.AND.push({
        notifierId: {
          equals: requestor.id,
        },
      });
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
  async findOne(id: string, requestor: Requestor) {
    const hasApplicationReadPerms = await this.checkPermissions.can(
      [Permission.ReportRead, Permission.ReportManage],
      requestor,
    );

    const where: Prisma.ReportWhereUniqueInput = {
      id,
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

  /**
   * Met à jour un signalement existant.
   * @param id L'identifiant du signalement.
   * @param data Les données de mise à jour.
   * @returns Le signalement mis à jour.
   * @throws NotFoundException Si le signalement n'est pas trouvé.
   */
  // Scoping (#2367) : sur la route `/applications/:applicationId/reports`, le signalement doit
  // appartenir à cette application — sinon un ReportManage accordé sur A (via la matrice des
  // droits d'un type d'acteur) permettait de modifier/supprimer le signalement de n'importe
  // quelle autre application. `applicationId` est omis par le contrôleur global `/reports`, où
  // ReportManage est un droit de rôle global (CONTRIBUTOR+) couvrant volontairement tous les
  // signalements.
  private async assertBelongsToApplication(id: string, applicationId?: string) {
    if (!applicationId) return;
    const report = await this.prisma.report.findUnique({
      where: { id },
      select: { applicationId: true },
    });
    if (!report || report.applicationId !== applicationId) {
      throw new NotFoundException(REPORT_NOT_FOUND);
    }
  }

  async update(id: string, data: UpdateReportDto, applicationId?: string) {
    await this.assertBelongsToApplication(id, applicationId);
    return this.prisma.report.update({
      where: { id },
      data,
      include: {
        notifier: true,
        application: true,
        impersonator: true,
      },
    });
  }

  async delete(id: string, applicationId?: string) {
    await this.assertBelongsToApplication(id, applicationId);
    return this.prisma.report.delete({
      where: { id },
    });
  }
}
