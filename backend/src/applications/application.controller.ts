import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import { Request, Response } from "express";

import { Permission } from "@prisma/client";
import { RequiresBetaFeature } from "src/common/decorators/requires-beta-feature.decorator";
import { FeatureId } from "src/features/beta-features";
import { RequiredPermissions } from "src/common/decorators/required-permissions.decorator";
import { User } from "src/common/decorators/user.decorator";
import { PermissionGuard } from "src/common/guards/permission.guard";
import { APP_PERMISSIONS, AppPermissionsValues } from "src/common/utils/types";
import { MetadatasService } from "src/metadatas/metadatas.service";
import { Requestor } from "src/user/entities/user.entity";
import { UserId } from "../common/decorators/user-id.decorator";
import { ApplicationService } from "./application.service";
import { ApplicationTableExportService } from "./application-table-export.service";
import { ContactAdminDto } from "./dto/contact-admin.dto";
import {
  CreateApplicationDto,
  PatchApplicationDto,
} from "./dto/create-application.dto";
import {
  ApplicationDto,
  ApplicationSearchResultDto,
  CountByIqDto,
  CountByMonthDto,
  QualityCampaignActionDto,
  QualitySummaryDto,
} from "./dto/get-application.dto";
import { ApplicationSearchDto } from "./dto/search-application.dto";
import { ExportApplicationViewDto } from "./dto/export-application-view.dto";
import { ApplicationExportService } from "./export.service";
import { ApplicationProductExportService } from "./product-export.service";
import { HTML_EXPORT_CONTENT_TYPE } from "./export-html";
import { POWERPOINT_CONTENT_TYPE } from "./product-powerpoint";

@ApiTags("applications")
@Controller("applications")
export class ApplicationController {
  constructor(
    private readonly applicationService: ApplicationService,
    private readonly applicationExportService: ApplicationExportService,
    private readonly metadataService: MetadatasService,
    private readonly productExportService: ApplicationProductExportService,
    private readonly tableExportService: ApplicationTableExportService,
  ) {}

  @Post()
  @ApiBody({ type: CreateApplicationDto })
  @ApiOperation({
    summary: "Créer une nouvelle application",
    description: `
**Cet endpoint permet de créer une application complète.**

Vous devez fournir les informations suivantes :
- **label**: Le libellé de l'application.
- **shortName**: Le nom court de l'application.
- **logo**: L'URL du logo (peut être vide).
- **description**: Une description détaillée de l'application.
- **purposes**: Les domaines d'activité (ex: finance, HR, operations).
- **tags**: Des tags pour catégoriser l'application.
  - **firstProductionDate**: Date de première mise en production.
  - **plannedDecommissioningDate**: Date prévue de déclassement.
  - **source**: La source du libellé.
  - **value**: Le libellé alternatif.
- **compliances**: La liste des conformités associées avec :
  - Champs spécifiques selon le type de conformité (DIMA, PDMA, HOMOLOGATION, RGAA, DSFR, RGPD).
    `,
  })
  @ApiCreatedResponse({
    description: "Application créée avec succès.",
    type: ApplicationDto,
  })
  @UseGuards(PermissionGuard)
  @RequiredPermissions([Permission.CreateApplication])
  public async create(
    @Body() createApplicationDto: CreateApplicationDto,
    @User() requestor: Requestor,
  ) {
    const newApplication = await this.applicationService.createApplication(
      requestor,
      createApplicationDto,
    );
    return newApplication;
  }

  @Get("count-by-month")
  @ApiOperation({
    summary: "Liste le nombre d'applications sur les 6 derniers mois",
  })
  @ApiOkResponse({
    description: "Nombre d'applications par mois",
    type: CountByMonthDto,
    isArray: true,
  })
  async countByMonth(@User() requestor: Requestor): Promise<CountByMonthDto[]> {
    return this.applicationService.getApplicationsCountByMonth(
      undefined,
      requestor,
    );
  }

  @Get("count-by-iq")
  @ApiOperation({
    summary:
      "Liste le nombre d'applications par indice de qualité (de 0% à 100%)",
  })
  @ApiOkResponse({
    description: "Nombre d'applications par indice de qualité",
    type: CountByIqDto,
    isArray: true,
  })
  async countByIq(@User() requestor: Requestor): Promise<CountByIqDto[]> {
    return this.applicationService.getApplicationsCountByIq(requestor);
  }

  @Get()
  @ApiOperation({
    summary: "Rechercher et filtrer les applications",
    description: `Endpoint unifié pour rechercher, filtrer et paginer les applications.
      Supporte tous les types de filtres : label, shortName, tags, priorityRestart, hostingSearch, etc.
      Inclut la pagination et le tri.`,
  })
  @ApiOkResponse({
    description:
      "Liste des applications correspondant aux critères de recherche avec pagination.",
    type: ApplicationSearchResultDto,
  })
  async search(
    @Query() searchParams: ApplicationSearchDto,
    @User() requestor: Requestor,
  ): Promise<ApplicationSearchResultDto> {
    return this.applicationService.search(searchParams, requestor);
  }

  @Get(":applicationId/my-perms")
  @UseGuards(PermissionGuard)
  @RequiredPermissions([Permission.AppRead])
  @ApiOperation({
    summary: "Lister les droits de l'utilisateur sur l'application",
  })
  @ApiOkResponse({
    description: "Droits de l'utilisateur sur l'application",
    schema: {
      type: "array",
      items: {
        type: "string",
        enum: AppPermissionsValues,
      },
    },
  })
  @ApiParam({
    name: "applicationId",
    required: true,
    type: String,
  })
  getMyPerms(
    @Param("applicationId") applicationId: string,
    @User() user: Requestor,
  ): Promise<APP_PERMISSIONS[]> {
    return this.applicationService.getMyPerms(applicationId, user);
  }

  @Get(":applicationId/contact-admin")
  @UseGuards(PermissionGuard)
  @RequiredPermissions([Permission.AppRead])
  @ApiOperation({
    summary:
      "Administrateur à contacter pour cette application (accès incomplet)",
    description: `Renvoie l'administrateur le plus pertinent à contacter : l'admin local le plus
      récent dont le périmètre couvre les acteurs/directions métier de l'application, sinon
      l'admin global le plus récent, sinon une adresse support si aucun administrateur n'existe.`,
  })
  @ApiOkResponse({
    description: "Administrateur à contacter",
    type: ContactAdminDto,
  })
  @ApiParam({
    name: "applicationId",
    required: true,
    type: String,
  })
  getContactAdmin(
    @Param("applicationId") applicationId: string,
  ): Promise<ContactAdminDto> {
    return this.applicationService.getContactAdmin(applicationId);
  }

  @Get("export/excel")
  @UseGuards(PermissionGuard)
  @RequiresBetaFeature(FeatureId.CatalogueExcelExport)
  @RequiredPermissions([Permission.DataExport])
  @ApiOperation({
    summary: "Exporter les applications en Excel",
    description: `Permet d'exporter les applications en un fichier Excel.
      Vous pouvez ajouter des filtres de recherche pour n'exporter que les applications correspondantes.
      L'export n'est pas paginé : \`page\` et \`pageSize\` sont ignorés, toutes les applications correspondant aux filtres sont exportées.
      Les filtres par défaut de la recherche s'appliquent (ex. plage d'IQ 0-100 : ajoutez \`iq__isNull=true\` pour inclure les applications sans IQ).
      Accès limité aux utilisateurs avec privilège admin.`,
  })
  @ApiOkResponse({
    description: "Export Excel des applications",
    content: {
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
        schema: {
          type: "string",
          format: "binary",
        },
      },
    },
  })
  @ApiForbiddenResponse({
    description: "Accès refusé - Privilège admin requis",
  })
  async exportExcel(
    @Query() searchParams: ApplicationSearchDto,
    @Res() res: Response,
    @UserId() requestorId: string,
    @User() user: Requestor,
  ) {
    const buffer =
      await this.applicationExportService.exportSearchResultsToExcel(
        searchParams,
        user,
      );

    await this.metadataService.createMetadata({
      createdById: requestorId,
      title: "des données",
      type: "export",
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=applications_export.xlsx",
    );
    res.setHeader("Cache-Control", "no-store");
    res.send(buffer);
  }

  @Post("export/excel-view")
  @HttpCode(HttpStatus.OK)
  @UseGuards(PermissionGuard)
  @RequiresBetaFeature(FeatureId.CatalogueExcelExport)
  @RequiredPermissions([Permission.DataExport])
  @ApiOperation({
    summary: "Exporter la vue du catalogue en Excel",
    description:
      "Extrait de présentation avec les colonnes sélectionnées dans leur ordre, " +
      "toutes les applications autorisées correspondant aux filtres et une feuille de contexte.",
  })
  @ApiOkResponse({
    description: "Extrait Excel de la vue du catalogue",
    content: {
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
        schema: { type: "string", format: "binary" },
      },
    },
  })
  @ApiForbiddenResponse({
    description: "Droit d’export ou accès aux colonnes demandées manquant",
  })
  async exportExcelView(
    @Query() searchParams: ApplicationSearchDto,
    @Body() selection: ExportApplicationViewDto,
    @Req() req: Request,
    @Res() res: Response,
    @UserId() requestorId: string,
    @User() user: Requestor,
  ) {
    const buffer = await this.tableExportService.exportExcel(
      searchParams,
      selection,
      user,
      req.get("origin"),
    );
    await this.metadataService.createMetadata({
      createdById: requestorId,
      title: "de la vue du catalogue en Excel",
      type: "export",
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=applications_vue_export.xlsx",
    );
    res.setHeader("Cache-Control", "no-store");
    res.send(buffer);
  }

  @Get("export/html")
  @UseGuards(PermissionGuard)
  @RequiresBetaFeature(FeatureId.CatalogueHtmlExport)
  @RequiredPermissions([Permission.DataExport])
  @ApiOperation({
    summary: "Exporter les applications en HTML",
    description:
      "Version HTML autonome des mêmes données et colonnes que l'export Excel. " +
      "Les mêmes filtres, le tri et le périmètre de lecture s'appliquent. " +
      "L'export n'est pas paginé : page et pageSize sont ignorés.",
  })
  @ApiOkResponse({
    description: "Export HTML des applications",
    content: {
      "text/html": { schema: { type: "string", format: "binary" } },
    },
  })
  @ApiForbiddenResponse({
    description:
      "Droit d'export et capacité bêta requis tant que la fonctionnalité est en bêta",
  })
  async exportHtml(
    @Query() searchParams: ApplicationSearchDto,
    @Res() res: Response,
    @UserId() requestorId: string,
    @User() user: Requestor,
  ) {
    const buffer =
      await this.applicationExportService.exportSearchResultsToHtml(
        searchParams,
        user,
      );
    await this.metadataService.createMetadata({
      createdById: requestorId,
      title: "des données en HTML",
      type: "export",
    });
    res.setHeader("Content-Type", HTML_EXPORT_CONTENT_TYPE);
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=applications_export.html",
    );
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buffer);
  }

  @Post(":applicationId/export/powerpoint")
  @HttpCode(HttpStatus.OK)
  @UseGuards(PermissionGuard)
  @RequiresBetaFeature(FeatureId.ProductPowerpointExport)
  @RequiredPermissions([Permission.AppRead])
  @ApiOperation({
    summary: "Exporter la fiche produit en PowerPoint",
    description:
      "Produit un fichier PPTX modifiable à partir des informations générales de la fiche. " +
      "Accessible avec AppRead, sans privilège administrateur. La dette technique et les " +
      "contacts ne sont pas inclus. Chaque export est journalisé avec l'utilisateur, " +
      "l'application et la date. Les textes longs sont conservés dans des diapositives de détail.",
  })
  @ApiParam({ name: "applicationId", type: String })
  @ApiOkResponse({
    description: "Fiche produit PowerPoint",
    content: {
      [POWERPOINT_CONTENT_TYPE]: {
        schema: { type: "string", format: "binary" },
      },
    },
  })
  @ApiForbiddenResponse({ description: "Lecture de la fiche non autorisée" })
  @ApiNotFoundResponse({ description: "Application non trouvée" })
  async exportProductPowerpoint(
    @Param("applicationId") applicationId: string,
    @UserId() requestorId: string,
    @Res() res: Response,
  ) {
    const buffer =
      await this.productExportService.exportProductCard(applicationId);
    await this.metadataService.createMetadata({
      applicationId,
      createdById: requestorId,
      title: "de la fiche produit en PowerPoint",
      type: "export",
    });
    res.setHeader("Content-Type", POWERPOINT_CONTENT_TYPE);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=fiche-produit-${applicationId}.pptx`,
    );
    res.setHeader("Cache-Control", "no-store");
    res.send(buffer);
  }

  @Post(":applicationId/export/html")
  @HttpCode(HttpStatus.OK)
  @UseGuards(PermissionGuard)
  @RequiresBetaFeature(FeatureId.ProductHtmlExport)
  @RequiredPermissions([Permission.AppRead])
  @ApiOperation({
    summary: "Exporter la fiche produit en HTML",
    description:
      "Version HTML autonome des informations générales de la fiche produit " +
      "PowerPoint. Le même droit AppRead et la même sélection de données " +
      "s'appliquent, sans dette technique ni contacts. Chaque export est journalisé.",
  })
  @ApiParam({ name: "applicationId", type: String })
  @ApiOkResponse({
    description: "Fiche produit HTML",
    content: {
      "text/html": { schema: { type: "string", format: "binary" } },
    },
  })
  @ApiForbiddenResponse({ description: "Lecture de la fiche non autorisée" })
  @ApiNotFoundResponse({ description: "Application non trouvée" })
  async exportProductHtml(
    @Param("applicationId") applicationId: string,
    @UserId() requestorId: string,
    @Res() res: Response,
  ) {
    const buffer =
      await this.productExportService.exportProductCardToHtml(applicationId);
    await this.metadataService.createMetadata({
      applicationId,
      createdById: requestorId,
      title: "de la fiche produit en HTML",
      type: "export",
    });
    res.setHeader("Content-Type", HTML_EXPORT_CONTENT_TYPE);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=fiche-produit-${applicationId}.html`,
    );
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buffer);
  }

  @Get(":applicationId")
  @UseGuards(PermissionGuard)
  @RequiredPermissions([Permission.AppRead])
  @ApiOperation({
    summary: "Récupérer une application spécifique par ID",
    description: `
Cet endpoint permet de récupérer les détails complets d'une application en fonction de son identifiant unique.

Le paramètre **id** doit être fourni dans l'URL.
    `,
  })
  @ApiOkResponse({
    description: "Application trouvée avec succès",
    type: ApplicationDto,
  })
  async findOne(
    @Param("applicationId") id: string,
    @User() user: Requestor,
  ): Promise<ApplicationDto> {
    return this.applicationService.getApplicationById(id, user);
  }

  @Get(":applicationId/quality-summary")
  @UseGuards(PermissionGuard)
  @RequiredPermissions([Permission.AppRead])
  @ApiOperation({
    summary: "Récupérer le résumé qualité d'une application",
    description:
      "Retourne les indicateurs OUI/NON pour l'indice de qualité. Accessible à tous les rôles ayant AppRead.",
  })
  @ApiOkResponse({ type: QualitySummaryDto })
  @ApiParam({ name: "applicationId", type: String })
  async getQualitySummary(
    @Param("applicationId") id: string,
  ): Promise<QualitySummaryDto> {
    return this.applicationService.getQualitySummary(id);
  }

  @Get(":applicationId/quality-campaign-actions")
  @UseGuards(PermissionGuard)
  @RequiredPermissions([Permission.AppRead])
  @ApiOperation({
    summary:
      "Récupérer les actions de mise en qualité complétées sur cette application pendant une campagne",
  })
  @ApiOkResponse({ type: [QualityCampaignActionDto] })
  @ApiParam({ name: "applicationId", type: String })
  async getQualityCampaignActions(
    @Param("applicationId") id: string,
  ): Promise<QualityCampaignActionDto[]> {
    return this.applicationService.getQualityCampaignActions(id);
  }

  @Get("data-quality/update")
  @UseGuards(PermissionGuard)
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Mettre à jour l'indice de qualité de toutes les applications",
    description: ` Cet endpoint permet de mettre à jour l'indice de qualité des applications existantes.
    Seulement accessible par les administrateurs.
    `,
  })
  @ApiAcceptedResponse({
    description: "Mise à jour des indices de qualité en cours...",
    type: String,
  })
  @ApiForbiddenResponse({
    description: "Accès refusé - Privilège admin requis",
  })
  @HttpCode(HttpStatus.ACCEPTED)
  async updateAllApplicationsQuality() {
    this.applicationService.updateAllApplicationsQualityInBackground();
    return {
      message: "Mise à jour des indices de qualité en cours...",
    };
  }

  @Patch(":applicationId")
  @UseGuards(PermissionGuard)
  @RequiredPermissions([Permission.AppWrite, Permission.AppWritePriority])
  @ApiOperation({
    summary: "Mettre à jour une application",
    description: ` Cet endpoint permet de mettre à jour une application existante.
    Vous devez fournir l'identifiant de l'application dans l'URL et les nouvelles données dans le corps de la requête. Les données de mise à jour doivent correspondre aux champs.
    `,
  })
  @ApiOkResponse({
    description: "Application mise à jour avec succès",
    type: ApplicationDto,
  })
  async update(
    @User() requestor: Requestor,
    @Param("applicationId") id: string,
    @Body() applicationToUpdate: PatchApplicationDto,
  ): Promise<ApplicationDto> {
    Logger.log({
      message: "Début de la modification de l'application",
      applicationToUpdate,
      action: "patch",
    });
    return this.applicationService.update({
      applicationId: id,
      data: applicationToUpdate,
      requestor,
    });
  }

  @Delete(":applicationId")
  @UseGuards(PermissionGuard)
  // #2506 : `DeleteApplication` (socle administrateur, non déléguable) protège enfin la route
  // qu'elle nomme — le front conditionnait déjà le bouton sur cette permission.
  @RequiredPermissions([Permission.DeleteApplication])
  @ApiOperation({
    summary: "Supprimer une application",
    description: "Supprime une application par son ID.",
  })
  @ApiNoContentResponse({
    description: "Application supprimée avec succès.",
  })
  @ApiNotFoundResponse({ description: "Application non trouvée." })
  @ApiConflictResponse({
    description:
      "Suppression refusée : des données liées empêchent la suppression de l'application.",
  })
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param("applicationId") id: string) {
    await this.applicationService.deleteApplication(id);
    return { message: "Application supprimée avec succès." };
  }
}
