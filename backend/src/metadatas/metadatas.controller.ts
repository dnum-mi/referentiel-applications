import { scopedHistoryText } from "src/common/utils/relation-history";
import { applicationScopeWhere } from "src/common/utils/application-scope";
import { User } from "src/common/decorators/user.decorator";
import type { Requestor } from "src/user/entities/user.entity";
import { Controller, Get, Param, Query, UseGuards } from "@nestjs/common";
import {
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import { Permission } from "@prisma/client";
import { RequiredPermissions } from "src/common/decorators/required-permissions.decorator";
import { PermissionGuard } from "src/common/guards/permission.guard";
import {
  FirstLastMetadataDto,
  MetadataDto,
  MetadataFiltersDto,
} from "./dto/metadata.dto";
import { MetadatasService } from "./metadatas.service";
import { PaginatedResponseDto } from "src/common/dto/paginated-response.dto";

// #2440 : cette route n'est PAS scopée par application (contrairement à
// ApplicationMetadatasController ci-dessous) — chaque entrée expose en clair les
// anciennes/nouvelles valeurs des champs modifiés (emails d'acteurs, dates de conformité…).
// Réservée aux administrateurs, seuls habilités à voir l'historique complet toutes
// applications confondues, y compris celles où ils n'ont par ailleurs aucun droit de lecture.
@ApiTags("Metadatas")
@UseGuards(PermissionGuard)
@Controller("metadatas")
export class MetadatasController {
  constructor(private readonly metadataService: MetadatasService) {}

  @Get()
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({ summary: "Récupérer toutes les métadonnées" })
  @ApiOkResponse({
    description: "Récupérer toutes les métadonnées",
    type: PaginatedResponseDto.of(MetadataDto),
  })
  find(@Query() filters: MetadataFiltersDto) {
    return this.metadataService.find(filters);
  }

  @Get(":id")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({ summary: "Récupérer une métadonnée par son ID" })
  @ApiParam({ name: "id", description: "ID de la métadonnée" })
  @ApiOkResponse({
    description: "Détails de la métadonnée",
    type: MetadataDto,
  })
  findOne(@Param("id") id: string) {
    return this.metadataService.findOne(id, {
      application: true,
      createdBy: true,
      impersonator: true,
    });
  }
}

@ApiTags("Metadatas")
@UseGuards(PermissionGuard)
@Controller("applications/:applicationId/metadatas")
export class ApplicationMetadatasController {
  constructor(private readonly metadataService: MetadatasService) {}

  @Get()
  @RequiredPermissions([Permission.MetadataRead])
  @ApiOperation({
    summary: "Récupérer toutes les métadonnées d'une application",
  })
  @ApiParam({ name: "applicationId", description: "ID de l'application" })
  @ApiOkResponse({
    description: "Liste des métadonnées",
    type: PaginatedResponseDto.of(MetadataDto),
  })
  async find(
    @Param("applicationId") applicationId: string,
    @Query() filters: MetadataFiltersDto,
    @User() requestor: Requestor,
  ) {
    const page = await this.metadataService.find({ ...filters, applicationId });
    if (applicationScopeWhere(requestor)) {
      for (const entry of page.results)
        entry.description = scopedHistoryText(entry.description);
    }
    return page;
  }

  @Get("first-last")
  @UseGuards(PermissionGuard)
  @RequiredPermissions([Permission.MetadataRead])
  @ApiOperation({
    summary: "Retourne la première et la dernière métadonnée d'une application",
  })
  @ApiParam({ name: "applicationId", description: "ID de l'application" })
  @ApiOkResponse({
    description: "La première et la dernière métadonnée",
    type: FirstLastMetadataDto,
  })
  async getFirstAndLastMetadata(
    @Param("applicationId") applicationId: string,
    @User() requestor: Requestor,
  ): Promise<FirstLastMetadataDto> {
    const entries =
      await this.metadataService.getFirstAndLastMetadata(applicationId);
    if (applicationScopeWhere(requestor)) {
      for (const entry of [entries.first, entries.last]) {
        if (entry) entry.description = scopedHistoryText(entry.description);
      }
    }
    return entries;
  }
}
