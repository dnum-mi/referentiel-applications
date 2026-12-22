import { relationScopeWhere } from "src/relationship/relation-scope";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { CreateApplicationDto } from "src/applications/dto/create-application.dto";
import { ApplicationSearchResultDto } from "src/applications/dto/get-application.dto";
import { TechnicalDebtPointDto } from "src/applications/dto/technical-debt-point.dto";
import { ApplicationWithAllRelations } from "src/applications/types/application.type";
import { PrismaService } from "src/prisma/prisma.service";
import { CreateTagDto } from "src/tag/dto/tag.dto";
import {
  ApplicationSearchFilters,
  IApplicationRepository,
} from "./application.repository.interface";

@Injectable()
export class ApplicationRepository implements IApplicationRepository {
  constructor(private readonly prisma: PrismaService) {}

  public async create(
    application: Omit<CreateApplicationDto, "status" | "labels">,
    existingTags: CreateTagDto[],
  ) {
    return this.prisma.application.create({
      data: {
        ...application,
        tags: {
          connect: existingTags,
        },
        labels: undefined,
        quality: 0,
      },
      include: {
        tags: true,
      },
    });
  }

  public async findById(id: string, scope?: Prisma.ApplicationWhereInput) {
    return this.prisma.application.findUnique({
      where: { ...scope, id },
      include: {
        currentStatus: true, // Include the current status via FK
        relationsAsSource: {
          where: relationScopeWhere(scope),
          include: { targetApplication: { select: { id: true, label: true } } },
        },
        relationsAsTarget: {
          where: relationScopeWhere(scope),
          include: { sourceApplication: { select: { id: true, label: true } } },
        },
        tags: true,
        businessDivisions: true,
      },
    });
  }

  /**
   * Relations chargées pour chaque ligne d'une liste d'applications. Partagé
   * entre la recherche classique (`findApplications`) et la recherche full-text
   * triée par pertinence (`findMatchingApplicationsPage`). Le millésime filtre
   * aussi l'évaluation chargée, pas seulement la sélection des applications.
   */
  private buildListInclude(millesime?: number) {
    const since = new Date();
    since.setMonth(since.getMonth() - 12);

    return {
      currentStatus: true,
      technicalDebtInfo: {
        where: millesime == null ? undefined : { millesime },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
      businessDivisions: true,
      hostings: {
        include: {
          hostingOption: true,
        },
      },
      actors: {
        include: {
          organization: {
            select: { id: true, path: true, sigle: true },
          },
          actorType: true,
        },
      },
      compliance: true,
      rgaaCompliances: { select: { score_percentage: true } },
      labels: true,
      externalRessource: true,
      tags: true,
      _count: {
        select: {
          applicationViews: {
            where: {
              createdAt: { gte: since },
            },
          },
        },
      },
    } satisfies Prisma.ApplicationInclude;
  }

  /**
   * Ligne de liste : dette technique aplatie et conformités RGAA réduites au
   * meilleur score (même règle que le tri `rgaa`, cf. `sortApplicationIdsRaw`).
   */
  private toSearchItem<
    T extends { rgaaCompliances: { score_percentage: unknown }[] },
  >(
    app: T,
  ): Omit<T, "rgaaCompliances"> & { rgaaScorePercentage: number | null } {
    const { rgaaCompliances, ...rest } = this.flattenTechnicalDebt(app);
    const scores = rgaaCompliances
      .map((rgaa) => rgaa.score_percentage)
      .filter((score) => score != null)
      .map(Number);
    return {
      ...rest,
      rgaaScorePercentage: scores.length ? Math.max(...scores) : null,
    };
  }

  /** Aplatit le dernier point de dette technique (relation historisée -> objet unique). */
  private flattenTechnicalDebt<T>(app: T): T {
    return {
      ...app,
      technicalDebtInfo:
        (app as unknown as { technicalDebtInfo: TechnicalDebtPointDto[] })
          .technicalDebtInfo[0] ?? null,
    };
  }

  /**
   * Toutes les lignes de liste correspondant au filtre, sans pagination, avec
   * le nombre de consultations à plat comme dans la réponse de la recherche.
   */
  public async findSearchItems(
    where: Prisma.ApplicationWhereInput,
    orderBy: Prisma.ApplicationOrderByWithRelationInput,
  ) {
    const applications = await this.prisma.application.findMany({
      where,
      orderBy,
      include: this.buildListInclude(),
    });
    return applications.map((app) => {
      const { _count, ...rest } = this.toSearchItem(app);
      return { ...rest, applicationViews: _count.applicationViews };
    });
  }

  public async findApplications(
    filters: ApplicationSearchFilters,
    where: Prisma.ApplicationWhereInput,
    orderBy: Prisma.ApplicationOrderByWithRelationInput,
  ): Promise<ApplicationSearchResultDto> {
    const { page = 0, pageSize } = filters;
    const skip =
      pageSize && pageSize > 0 ? Math.max(0, page) * pageSize : undefined;
    const take = pageSize && pageSize > 0 ? pageSize : undefined;

    // Total et page dans une seule transaction (isolation "repeatable read") :
    // sans ça, `findMany` et `aggregate` sont deux requêtes indépendantes qui
    // peuvent voir un état différent de la table si une écriture concurrente
    // (recalcul de l'IQ, changement de statut...) survient entre les deux,
    // désynchronisant le total affiché du nombre de lignes réellement rendues.
    const [results, aggregate] = await this.prisma.$transaction(
      [
        this.prisma.application.findMany({
          where,
          orderBy,
          skip,
          take,
          include: this.buildListInclude(filters.millesime),
        }),
        this.prisma.application.aggregate({
          where,
          _count: { _all: true },
          _avg: { quality: true },
        }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    // Prisma decimal extension returns runtime numbers, so we cast to API DTOs.
    return {
      results: results.map((app) => this.toSearchItem(app)),
      total: aggregate._count._all,
      averageIq: aggregate._avg.quality ?? 0,
    } as unknown as ApplicationSearchResultDto;
  }

  /**
   * Ensemble filtré + page demandée, dans une seule transaction (isolation
   * "repeatable read") : le total (déduit de l'ensemble filtré) et les fiches
   * de la page proviennent du même instantané DB. Sans ça, une écriture
   * concurrente entre les deux requêtes peut faire disparaître un id compté
   * dans le total mais absent de la page rechargée (silencieusement éliminé
   * par le filtre sur les enregistrements introuvables), d'où un total affiché
   * supérieur au nombre de lignes réellement rendues.
   * `computeOrderedIds` reçoit l'ensemble filtré et rend l'ordre final
   * (pertinence full-text ou tri SQL brut), appliqué avant pagination.
   */
  public async findMatchingApplicationsPage(
    filters: ApplicationSearchFilters,
    where: Prisma.ApplicationWhereInput,
    computeOrderedIds: (
      matching: { id: string; quality: number | null }[],
    ) => Promise<string[]> | string[],
  ): Promise<ApplicationSearchResultDto> {
    const { page = 0, pageSize = 15 } = filters;
    const safePage = Math.max(0, page);

    return this.prisma.$transaction(
      async (tx) => {
        const matching = await tx.application.findMany({
          where,
          select: { id: true, quality: true },
        });

        const total = matching.length;
        const qualities = matching
          .map((app) => app.quality)
          .filter((quality): quality is number => quality !== null);
        const averageIq = qualities.length
          ? qualities.reduce((sum, quality) => sum + quality, 0) /
            qualities.length
          : 0;

        const orderedIds = await computeOrderedIds(matching);
        const pageIds =
          pageSize > 0
            ? orderedIds.slice(
                safePage * pageSize,
                safePage * pageSize + pageSize,
              )
            : orderedIds;

        const records = pageIds.length
          ? await tx.application.findMany({
              where: { id: { in: pageIds } },
              include: this.buildListInclude(filters.millesime),
            })
          : [];
        const byId = new Map(records.map((record) => [record.id, record]));

        // Prisma decimal extension returns runtime numbers, so we cast to API DTOs.
        const results = pageIds
          .map((id) => byId.get(id))
          .filter((record): record is NonNullable<typeof record> =>
            Boolean(record),
          )
          .map((app) => this.toSearchItem(app));

        return {
          results,
          total,
          averageIq,
        } as unknown as ApplicationSearchResultDto;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  /**
   * Millésime de campagne dette IT le plus récent du périmètre. `null` s'il n'existe aucune évaluation.
   */
  public async findLatestMillesime(
    scope?: Prisma.ApplicationWhereInput,
  ): Promise<number | null> {
    const latest = await this.prisma.technicalDebtInfo.aggregate({
      where: { application: scope },
      _max: { millesime: true },
    });
    return latest._max.millesime;
  }

  /**
   * Millésimes de campagne dette IT disponibles, triés du plus récent au plus
   * ancien.
   */
  public async findDistinctMillesimes(
    scope?: Prisma.ApplicationWhereInput,
  ): Promise<number[]> {
    const rows = await this.prisma.technicalDebtInfo.findMany({
      where: { application: scope },
      distinct: ["millesime"],
      select: { millesime: true },
      orderBy: { millesime: "desc" },
    });
    return rows.map((row) => row.millesime);
  }

  public async findTechnicalDebtPoints(
    where: Prisma.ApplicationWhereInput,
    orderBy: Prisma.ApplicationOrderByWithRelationInput,
    millesime?: number,
  ): Promise<TechnicalDebtPointDto[]> {
    const results = await this.prisma.application.findMany({
      where,
      orderBy,
      select: {
        id: true,
        label: true,
        shortName: true,
        technicalDebtInfo: {
          where: millesime == null ? undefined : { millesime },
          orderBy: { createdAt: "desc" as const },
          take: 1,
          select: {
            technicalMaturity: true,
            businessMaturity: true,
            costContainment: true,
            millesime: true,
          },
        },
      },
    });

    // Prisma decimal extension returns runtime numbers, so we cast to API DTOs.
    // technicalDebtInfo is now a list (historized), we extract the most recent entry.
    return results.map((app) => ({
      ...app,
      technicalDebtInfo: app.technicalDebtInfo[0] ?? null,
    })) as unknown as TechnicalDebtPointDto[];
  }

  async findAllWithFullRelations(
    where?: Prisma.ApplicationWhereInput,
    orderBy?: Prisma.ApplicationOrderByWithRelationInput,
    scope?: Prisma.ApplicationWhereInput,
  ): Promise<ApplicationWithAllRelations[]> {
    return await this.prisma.application.findMany({
      where,
      orderBy,
      include: {
        currentStatus: true,
        metadatas: true,
        compliance: true,
        labels: {
          include: {
            labelSource: true,
          },
        },
        tags: true,
        externalRessource: true,
        reports: true,
        statuses: true,
        technologies: true,
        actors: {
          include: {
            actorType: true,
          },
        },
        hostings: {
          include: {
            hostingOption: true,
          },
        },
        relationsAsSource: {
          where: relationScopeWhere(scope),
          include: { targetApplication: true },
        },
        relationsAsTarget: {
          where: relationScopeWhere(scope),
          include: { sourceApplication: true },
        },
      },
    });
  }

  public async delete(id: string): Promise<void> {
    await this.prisma.application.delete({
      where: { id },
    });
  }
}
