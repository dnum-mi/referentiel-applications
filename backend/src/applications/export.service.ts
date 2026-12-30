import { Injectable } from "@nestjs/common";
import { ApplicationSearchDto } from "./dto/search-application.dto";
import { ExportApplicationsUseCase } from "./usecases/application-export.usecase";
import { ApplicationRepository } from "./infrastructure/repository/application.repository";
import { PrismaQueryBuilder } from "./prisma-query-builder.service";
import { Requestor } from "src/user/entities/user.entity";
import { CheckPermissions } from "src/common/service/check-permissions.service";
import { Permission } from "@prisma/client";
import type { ApplicationWithAllRelations } from "./types/application.type";
import { ApplicationSearchService } from "./search/application-search.service";

@Injectable()
export class ApplicationExportService {
  constructor(
    private readonly repository: ApplicationRepository,
    private readonly exportApplicationsUseCase: ExportApplicationsUseCase,
    private readonly prismaQueryBuilder: PrismaQueryBuilder,
    private readonly checkPermissions: CheckPermissions,
    private readonly applicationSearchService: ApplicationSearchService,
  ) {}

  async exportSearchResultsToExcel(
    searchParams: ApplicationSearchDto,
    requestor: Requestor,
  ): Promise<Buffer> {
    return this.exportApplicationsUseCase.executeWithApps(
      await this.getSearchResults(searchParams, requestor),
    );
  }

  async exportSearchResultsToHtml(
    searchParams: ApplicationSearchDto,
    requestor: Requestor,
  ): Promise<Buffer> {
    return this.exportApplicationsUseCase.executeHtmlWithApps(
      await this.getSearchResults(searchParams, requestor),
    );
  }

  private async getSearchResults(
    searchParams: ApplicationSearchDto,
    requestor: Requestor,
  ): Promise<ApplicationWithAllRelations[]> {
    const query = await this.buildScopedQuery(searchParams, requestor);
    if (query === null) return [];

    const { sortBy = "shortName", order = "asc" } = searchParams;
    const orderBy = this.prismaQueryBuilder.buildOrderBy(sortBy, order);
    const applications = await this.repository.findAllWithFullRelations(
      query.where,
      orderBy,
      query.relationScope,
    );

    // DataExport est une capacité délégable, y compris aux visiteurs : elle
    // n'accorde pas la lecture de la stack de toutes les fiches exportées.
    const authorizedApplications = await Promise.all(
      applications.map(async (application) => {
        if (application.technologies.length === 0) return application;
        const canReadTechnologies = await this.checkPermissions.can(
          [Permission.TechnologyRead],
          requestor,
          application.id,
        );
        return canReadTechnologies
          ? application
          : { ...application, technologies: [] };
      }),
    );

    return authorizedApplications;
  }

  /// Filtre de recherche restreint au périmètre du demandeur, sans pagination : toutes les
  /// applications correspondant aux filtres, quel que soit `page`/`pageSize`. Mêmes filtres que
  /// la recherche (ApplicationService.search), millésime et texte libre compris.
  /// `null` si le demandeur ne peut lire aucune application.
  async buildScopedWhere(
    searchParams: ApplicationSearchDto,
    requestor: Requestor,
  ) {
    const query = await this.buildScopedQuery(searchParams, requestor);
    return query?.where ?? null;
  }

  private async buildScopedQuery(
    searchParams: ApplicationSearchDto,
    requestor: Requestor,
  ) {
    const hasAppList = await this.checkPermissions.can(
      [Permission.AppList],
      requestor,
    );
    const hasAppRead = await this.checkPermissions.can(
      [Permission.AppRead],
      requestor,
    );
    if (!hasAppList && !hasAppRead) return null;

    const query = await this.prismaQueryBuilder.buildSearchQuery(
      searchParams,
      requestor,
      hasAppList
        ? undefined
        : {
            actorEmail: requestor?.email,
            businessDivisionId: requestor?.organization?.businessDivisionId,
          },
    );
    if (searchParams.millesime != null) {
      query.where.AND.push(
        this.prismaQueryBuilder.buildTechnicalDebtInfo(searchParams.millesime),
      );
    }
    // `qPrefix` (autocomplétion) est prioritaire sur `q`, comme dans la recherche.
    const prefixText = searchParams.qPrefix?.trim();
    const fullText = searchParams.q?.trim();
    if (prefixText || fullText) {
      const ranked = prefixText
        ? await this.applicationSearchService.fullTextSearchPrefix(
            prefixText,
            requestor,
          )
        : await this.applicationSearchService.fullTextSearch(
            fullText!,
            requestor,
          );
      query.where.AND.push({ id: { in: ranked.map(({ id }) => id) } });
    }
    return query;
  }
}
