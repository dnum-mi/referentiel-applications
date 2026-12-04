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
import { Permission } from "@prisma/client";
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { PaginatedResponseDto } from "src/common/dto";
import {
  CreateHostingOptionDto,
  HostingOptionDto,
  HostingOptionFiltersDto,
  HostingOptionWithUsageDto,
  UpdateHostingOptionDto,
} from "./dto/hosting-option.dto";
import { HostingOptionService } from "./hosting-option.service";
import { PermissionGuard } from "src/common/guards/permission.guard";
import { RequiredPermissions } from "src/common/decorators/required-permissions.decorator";

@ApiTags("HostingOptions")
// #2369 : ce catalogue d'options d'hébergement est PARTAGÉ (aucun `:applicationId` dans les
// routes). La lecture reste ouverte à tout utilisateur authentifié (le catalogue est consommé à la
// saisie d'un hébergement sur une fiche), mais les écritures sont réservées aux administrateurs :
// supprimer une option référencée met son `hostingOptionId` à NULL sur TOUS les hébergements de
// TOUTES les applications (FK `SET NULL`). `GlobalAdminManage` est une permission globale, donc
// résoluble sur une route sans `:applicationId`, contrairement à `HostingWrite` (par application).
// #2446 : ce catalogue étant transverse, il relève de l'administrateur global et non d'un
// administrateur de périmètre.
@UseGuards(PermissionGuard)
@Controller("hosting-options")
export class HostingOptionController {
  constructor(private readonly hostingOptionService: HostingOptionService) {}

  @Post()
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({ summary: "Créer une option d’hébergement" })
  @HttpCode(201)
  @ApiCreatedResponse({
    description: "Option d’hébergement créée",
    type: HostingOptionDto,
  })
  @ApiConflictResponse({
    description: "Cette option d’hébergement existe déjà",
  })
  create(@Body() createHostingOptionDto: CreateHostingOptionDto) {
    return this.hostingOptionService.createHostingOption(
      createHostingOptionDto,
    );
  }

  @Get()
  @ApiOperation({
    summary: "Lister les options d’hébergement avec des filtres facultatifs",
  })
  @ApiOkResponse({
    description: "Liste paginée des options d’hébergement",
    type: PaginatedResponseDto.of(HostingOptionWithUsageDto),
  })
  findAll(@Query() filters: HostingOptionFiltersDto) {
    return this.hostingOptionService.findAllHostingOptions(filters);
  }

  @Patch(":id")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Modifier une option d’hébergement par son identifiant",
  })
  @ApiOkResponse({
    description: "Option d’hébergement mise à jour",
    type: HostingOptionDto,
  })
  @ApiNotFoundResponse({ description: "Option d’hébergement introuvable" })
  @ApiConflictResponse({
    description: "Cette option d’hébergement existe déjà",
  })
  update(
    @Param("id") id: string,
    @Body() updateHostingOptionDto: UpdateHostingOptionDto,
  ) {
    return this.hostingOptionService.updateHostingOption(
      id,
      updateHostingOptionDto,
    );
  }

  @Delete(":id")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Supprimer une option d’hébergement par son identifiant",
  })
  @HttpCode(204)
  @ApiNoContentResponse({
    description: "Option d’hébergement supprimée",
  })
  @ApiNotFoundResponse({
    description: "Option d’hébergement introuvable",
  })
  remove(@Param("id") id: string) {
    return this.hostingOptionService.delete(id);
  }
}
