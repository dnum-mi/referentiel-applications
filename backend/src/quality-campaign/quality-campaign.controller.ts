import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { Permission } from "@prisma/client";
import { RequiredPermissions } from "src/common/decorators/required-permissions.decorator";
import { User } from "src/common/decorators/user.decorator";
import { PaginatedResponseDto, PaginationDto } from "src/common/dto";
import { ApiErrorDto } from "src/common/dto/api-error.dto";
import { PermissionGuard } from "src/common/guards/permission.guard";
import type { Requestor } from "src/user/entities/user.entity";
import {
  CreateQualityCampaignDto,
  UpdateQualityCampaignDto,
  UpdateQualityCampaignStatusDto,
} from "./dto/create-quality-campaign.dto";
import {
  QualityCampaignDto,
  QualityCampaignPreviewDto,
} from "./dto/quality-campaign.dto";
import {
  QualityCampaignTargetDto,
  QualityCampaignTargetQueryDto,
} from "./dto/quality-campaign-target.dto";
import { QualityCampaignService } from "./quality-campaign.service";

@ApiTags("Quality Campaigns")
@Controller("quality-campaigns")
@UseGuards(PermissionGuard)
export class QualityCampaignController {
  constructor(private readonly service: QualityCampaignService) {}

  @Post()
  @RequiredPermissions([Permission.QualityCampaignManage])
  @ApiOperation({ summary: "Créer une campagne de mise en qualité" })
  @HttpCode(HttpStatus.CREATED)
  @ApiCreatedResponse({
    description: "Campagne créée",
    type: QualityCampaignDto,
  })
  create(@User() user: Requestor, @Body() body: CreateQualityCampaignDto) {
    return this.service.create(user.id, body, user);
  }

  @Get()
  @RequiredPermissions([Permission.QualityCampaignManage])
  @ApiOperation({
    summary: "Lister les campagnes de mise en qualité",
    description:
      "Les indicateurs portent sur les applications visibles. Pour un administrateur de périmètre, le tri targetCount utilise le nom de la campagne puis son identifiant afin de ne pas révéler le nombre global de cibles.",
  })
  @ApiOkResponse({
    description: "Liste des campagnes",
    type: PaginatedResponseDto.of(QualityCampaignDto),
  })
  findAll(@User() user: Requestor, @Query() filters: PaginationDto) {
    return this.service.findAll(filters, user);
  }

  @Get(":id")
  @RequiredPermissions([Permission.QualityCampaignManage])
  @ApiOperation({
    summary: "Détail d'une campagne de mise en qualité, avec son impact",
  })
  @ApiOkResponse({ description: "Campagne", type: QualityCampaignDto })
  @ApiNotFoundResponse({ description: "Campagne non trouvée" })
  findOne(@User() user: Requestor, @Param("id") id: string) {
    return this.service.findOne(id, user);
  }

  @Get(":id/targets")
  @RequiredPermissions([Permission.QualityCampaignManage])
  @ApiOperation({ summary: "Consulter les cibles figées et leur progression" })
  @ApiOkResponse({ type: PaginatedResponseDto.of(QualityCampaignTargetDto) })
  @ApiBadRequestResponse({
    description: "Campagne non envoyée ou paramètres invalides",
    type: ApiErrorDto,
  })
  @ApiForbiddenResponse({ description: "Gestion des campagnes non autorisée" })
  @ApiNotFoundResponse({ description: "Campagne non trouvée" })
  findTargets(
    @User() user: Requestor,
    @Param("id") id: string,
    @Query() query: QualityCampaignTargetQueryDto,
  ) {
    return this.service.findTargets(id, query, user);
  }

  @Get(":id/preview")
  @RequiredPermissions([Permission.QualityCampaignManage])
  @ApiOperation({
    summary:
      "Aperçu à la volée des applications actuellement matchées par le filtre de la campagne",
  })
  @ApiOkResponse({ description: "Aperçu", type: QualityCampaignPreviewDto })
  @ApiNotFoundResponse({ description: "Campagne non trouvée" })
  preview(@User() user: Requestor, @Param("id") id: string) {
    return this.service.preview(id, user);
  }

  @Patch(":id")
  @RequiredPermissions([Permission.QualityCampaignManage])
  @ApiOperation({ summary: "Modifier une campagne de mise en qualité" })
  @ApiOkResponse({
    description: "Campagne mise à jour",
    type: QualityCampaignDto,
  })
  @ApiNotFoundResponse({ description: "Campagne non trouvée" })
  update(
    @User() user: Requestor,
    @Param("id") id: string,
    @Body() body: UpdateQualityCampaignDto,
  ) {
    return this.service.update(id, body, user);
  }

  @Patch(":id/status")
  @RequiredPermissions([Permission.QualityCampaignManage])
  @ApiOperation({
    summary:
      "Changer librement le statut de la campagne (planifiée / en cours / terminée), dans n'importe quel sens",
  })
  @ApiOkResponse({
    description: "Campagne mise à jour",
    type: QualityCampaignDto,
  })
  @ApiNotFoundResponse({ description: "Campagne non trouvée" })
  updateStatus(
    @User() user: Requestor,
    @Param("id") id: string,
    @Body() body: UpdateQualityCampaignStatusDto,
  ) {
    return this.service.updateStatus(id, body.status, user);
  }

  @Delete(":id")
  @RequiredPermissions([Permission.QualityCampaignManage])
  @ApiOperation({ summary: "Supprimer une campagne de mise en qualité" })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: "Campagne supprimée" })
  @ApiNotFoundResponse({ description: "Campagne non trouvée" })
  remove(@User() user: Requestor, @Param("id") id: string) {
    return this.service.delete(id, user);
  }

  @Post(":id/send")
  @HttpCode(HttpStatus.OK)
  @RequiredPermissions([Permission.QualityCampaignManage])
  @ApiOperation({
    summary:
      "Déclencher immédiatement l'envoi de la campagne aux acteurs des applications ciblées",
  })
  @ApiOkResponse({ description: "Campagne envoyée", type: QualityCampaignDto })
  @ApiNotFoundResponse({ description: "Campagne non trouvée" })
  send(@User() user: Requestor, @Param("id") id: string) {
    return this.service.sendCampaign(id, user);
  }

  @Post(":id/send-sponsor-report")
  @HttpCode(HttpStatus.OK)
  @RequiredPermissions([Permission.QualityCampaignManage])
  @ApiOperation({
    summary:
      "Envoyer au sponsor de la campagne un email récapitulatif de l'impact courant",
  })
  @ApiOkResponse({ description: "Rapport envoyé", type: QualityCampaignDto })
  @ApiNotFoundResponse({ description: "Campagne non trouvée" })
  sendSponsorReport(@User() user: Requestor, @Param("id") id: string) {
    return this.service.sendSponsorReport(id, user);
  }
}
