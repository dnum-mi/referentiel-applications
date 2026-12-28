import { User } from "src/common/decorators/user.decorator";
import { applicationScopeWhere } from "src/common/utils/application-scope";
import type { Requestor } from "src/user/entities/user.entity";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { Permission } from "@prisma/client";

import { DataCatalogService } from "./data-catalog.service";
import {
  CreateDataDescriptionDto,
  DataDescriptionDto,
  DataDescriptionFiltersDto,
  UpdateDataDescriptionDto,
} from "./dto/create-data-description.dto";
import {
  CreateDataApplicationDto,
  CreateDataExposureDto,
  DataApplicationDto,
  DataExposureDto,
  UpdateDataApplicationDto,
  UpdateDataExposureDto,
} from "./dto/create-data-application.dto";
import { UserId } from "../common/decorators/user-id.decorator";
import { PaginatedResponseDto, PaginationDto } from "../common/dto";
import { PermissionGuard } from "../common/guards/permission.guard";
import { RequiredPermissions } from "../common/decorators/required-permissions.decorator";

@ApiTags("Data Catalog")
@ApiBearerAuth()
@UseGuards(PermissionGuard)
@Controller("data-catalog")
export class DataCatalogController {
  constructor(private readonly dataCatalogService: DataCatalogService) {}

  // =====================================================
  // DATA DESCRIPTIONS
  // =====================================================

  @Post("descriptions")
  @ApiOperation({ summary: "Créer une data description" })
  @ApiCreatedResponse({ type: DataDescriptionDto })
  @RequiredPermissions([Permission.DataWrite])
  createDescription(
    @Body() dto: CreateDataDescriptionDto,
    @User() requestor: Requestor,
  ) {
    return this.dataCatalogService.createDescription(
      dto,
      requestor.id,
      applicationScopeWhere(requestor),
    );
  }

  @Get("descriptions")
  @ApiOperation({ summary: "Lister les data descriptions" })
  @ApiOkResponse({ type: [DataDescriptionDto] })
  @RequiredPermissions([Permission.DataRead])
  findAllDescriptions(
    @Query() filters: DataDescriptionFiltersDto,
    @User() requestor: Requestor,
  ) {
    return this.dataCatalogService.findAllDescriptions(
      filters.page ?? 0,
      filters.pageSize ?? 15,
      filters.name,
      applicationScopeWhere(requestor),
    );
  }

  @Patch("descriptions/:id")
  @ApiOperation({ summary: "Mettre à jour une data description" })
  @ApiBody({ type: UpdateDataDescriptionDto })
  @ApiOkResponse({ type: DataDescriptionDto })
  @RequiredPermissions([Permission.DataWrite])
  updateDescription(
    @Param("id") id: string,
    @Body() dto: UpdateDataDescriptionDto,
    @User() requestor: Requestor,
  ) {
    return this.dataCatalogService.updateDescription(
      id,
      dto,
      requestor.id,
      applicationScopeWhere(requestor),
    );
  }

  @Delete("descriptions/:id")
  @HttpCode(204)
  @ApiOperation({ summary: "Supprimer une data description" })
  @RequiredPermissions([Permission.DataWrite])
  @ApiNoContentResponse({
    description: "Description de la donnée supprimée",
  })
  deleteDescription(@Param("id") id: string, @User() requestor: Requestor) {
    return this.dataCatalogService.deleteDescription(
      id,
      requestor.id,
      applicationScopeWhere(requestor),
    );
  }

  // =====================================================
  // APPLICATION DATA
  // =====================================================

  @Get("applications/:applicationId/:dataApplicationId")
  @ApiOperation({ summary: "Détail d'une donnée dans une application" })
  @ApiOkResponse({ type: DataApplicationDto })
  @RequiredPermissions([Permission.DataRead])
  async findOneApplicationData(
    @Param("applicationId") applicationId: string,
    @Param("dataApplicationId") dataApplicationId: string,
    @User() requestor: Requestor,
  ) {
    return this.dataCatalogService.findOneApplicationData(
      applicationId,
      dataApplicationId,
      applicationScopeWhere(requestor),
    );
  }

  @Get("applications/:applicationId")
  @ApiOperation({ summary: "Lister les données d'une application" })
  @ApiOkResponse({ type: PaginatedResponseDto.of(DataApplicationDto) })
  @RequiredPermissions([Permission.DataRead])
  findByApplication(
    @Param("applicationId") applicationId: string,
    @Query() pagination: PaginationDto,
    @User() requestor: Requestor,
  ) {
    return this.dataCatalogService.findByApplication(
      applicationId,
      pagination.page ?? 0,
      pagination.pageSize ?? 15,
      pagination.order,
      pagination.sortBy,
      applicationScopeWhere(requestor),
    );
  }

  @Post("applications/:applicationId")
  @ApiOperation({ summary: "Rattacher une donnée à une application" })
  @ApiCreatedResponse({ type: DataApplicationDto })
  @RequiredPermissions([Permission.DataWrite])
  createApplicationData(
    @Param("applicationId") applicationId: string,
    @Body() dto: CreateDataApplicationDto,
    @User() requestor: Requestor,
  ) {
    return this.dataCatalogService.createApplicationData(
      applicationId,
      dto,
      requestor.id,
      applicationScopeWhere(requestor),
    );
  }

  @Patch("applications/:applicationId/:dataApplicationId")
  @ApiOperation({ summary: "Mettre à jour une donnée applicative" })
  @ApiBody({ type: UpdateDataApplicationDto })
  @ApiOkResponse({ type: DataApplicationDto })
  @RequiredPermissions([Permission.DataWrite])
  updateApplicationData(
    @Param("applicationId") applicationId: string,
    @Param("dataApplicationId") dataApplicationId: string,
    @Body() dto: UpdateDataApplicationDto,
    @User() requestor: Requestor,
  ) {
    return this.dataCatalogService.updateApplicationData(
      applicationId,
      dataApplicationId,
      dto,
      requestor.id,
      applicationScopeWhere(requestor),
    );
  }

  @Delete("applications/:applicationId/:dataApplicationId")
  @HttpCode(204)
  @ApiOperation({ summary: "Détacher une donnée d'une application" })
  @ApiNoContentResponse({
    description: "Donnée applicative supprimée",
  })
  @RequiredPermissions([Permission.DataWrite])
  deleteApplicationData(
    @Param("applicationId") applicationId: string,
    @Param("dataApplicationId") dataApplicationId: string,
    @UserId() userId: string,
  ) {
    return this.dataCatalogService.deleteApplicationData(
      applicationId,
      dataApplicationId,
      userId,
    );
  }

  // =====================================================
  // DATA EXPOSURES
  // =====================================================

  @Post("applications/:applicationId/:dataApplicationId/exposures")
  @ApiOperation({ summary: "Ajouter une exposition à une donnée applicative" })
  @ApiCreatedResponse({ type: DataExposureDto })
  @RequiredPermissions([Permission.DataWrite])
  createExposure(
    @Param("applicationId") applicationId: string,
    @Param("dataApplicationId") dataApplicationId: string,
    @Body() dto: CreateDataExposureDto,
    @UserId() userId: string,
  ) {
    return this.dataCatalogService.createExposure(
      applicationId,
      dataApplicationId,
      dto,
      userId,
    );
  }

  @Patch("applications/:applicationId/:dataApplicationId/exposures/:exposureId")
  @ApiOperation({ summary: "Mettre à jour une exposition" })
  @ApiBody({ type: UpdateDataExposureDto })
  @ApiOkResponse({ type: DataExposureDto })
  @RequiredPermissions([Permission.DataWrite])
  updateExposure(
    @Param("applicationId") applicationId: string,
    @Param("dataApplicationId") dataApplicationId: string,
    @Param("exposureId") exposureId: string,
    @Body() dto: UpdateDataExposureDto,
    @UserId() userId: string,
  ) {
    return this.dataCatalogService.updateExposure(
      applicationId,
      dataApplicationId,
      exposureId,
      dto,
      userId,
    );
  }

  @Delete(
    "applications/:applicationId/:dataApplicationId/exposures/:exposureId",
  )
  @HttpCode(204)
  @ApiOperation({ summary: "Supprimer une exposition" })
  @ApiNoContentResponse({ description: "Exposition supprimée" })
  @RequiredPermissions([Permission.DataWrite])
  deleteExposure(
    @Param("applicationId") applicationId: string,
    @Param("dataApplicationId") dataApplicationId: string,
    @Param("exposureId") exposureId: string,
    @UserId() userId: string,
  ) {
    return this.dataCatalogService.deleteExposure(
      applicationId,
      dataApplicationId,
      exposureId,
      userId,
    );
  }
}
