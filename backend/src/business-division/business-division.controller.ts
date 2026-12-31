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
import { Permission } from "@prisma/client";
import { RequiredPermissions } from "src/common/decorators/required-permissions.decorator";
import { PaginatedResponseDto } from "src/common/dto";
import { User } from "src/common/decorators/user.decorator";
import type { Requestor } from "src/user/entities/user.entity";
import { PermissionGuard } from "src/common/guards/permission.guard";
import { BusinessDivisionService } from "./business-division.service";
import {
  BusinessDivisionDTO,
  BusinessDivisionFiltersDto,
  CreateBusinessDivisionDto,
  UpdateBusinessDivisionDto,
} from "./dto/business-division.dto";

@ApiTags("Business Division")
@UseGuards(PermissionGuard)
@Controller("business-division")
export class BusinessDivisionController {
  constructor(
    private readonly businessDivisionService: BusinessDivisionService,
  ) {}

  @Get()
  @RequiredPermissions([Permission.AppRead])
  @ApiOperation({
    summary: "Rechercher des directions métier.",
    description: `
    Cette route permet de rechercher selon les paramètres fournis :
  
    - Retourne une liste paginée ou non de directions métier.
    - Filtrage possible par nom.
    - Tri possible par :
      - \`label\`
    - Ordre : \`asc\` ou \`desc\`.
  `,
  })
  @ApiOkResponse({
    description:
      "Liste des directions métier avec le nombre d’organisations et le nombre d’applications visibles",
    type: PaginatedResponseDto.of(BusinessDivisionDTO),
  })
  findAll(
    @Query() filters: BusinessDivisionFiltersDto,
    @User() requestor: Requestor,
  ) {
    return this.businessDivisionService.search(filters, requestor);
  }

  @Post()
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Créer une direction métier.",
    description: `
Cet endpoint permet de créer une nouvelle direction métier.

Information requise :
- **label** : nom unique de la direction métier
    `,
  })
  @HttpCode(201)
  @ApiCreatedResponse({
    description: "Direction métier créée avec succès",
    type: BusinessDivisionDTO,
  })
  @ApiForbiddenResponse({
    description: "Accès refusé - Privilège admin requis",
  })
  @ApiConflictResponse({
    description: "Une direction métier existe déjà avec ce nom",
  })
  async create(@Body() createBusinessDivisionDto: CreateBusinessDivisionDto) {
    return await this.businessDivisionService.createDivision(
      createBusinessDivisionDto,
    );
  }

  @Patch(":id")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({ summary: "Modifier une direction métier" })
  @ApiOkResponse({
    description: "Direction métier mise à jour avec succès",
    type: BusinessDivisionDTO,
  })
  @ApiForbiddenResponse({
    description: "Accès refusé - Privilège admin requis",
  })
  @ApiNotFoundResponse({ description: "Direction métier non trouvée" })
  @ApiConflictResponse({
    description: "Une direction métier existe déjà avec ce nom",
  })
  @ApiParam({ name: "id", description: "ID de la direction métier à modifier" })
  async update(
    @Param("id") id: string,
    @Body() updateBusinessDivisionDto: UpdateBusinessDivisionDto,
  ) {
    return await this.businessDivisionService.updateDivision(
      id,
      updateBusinessDivisionDto,
    );
  }

  @Delete(":id")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({ summary: "Supprimer une direction métier" })
  @HttpCode(204)
  @ApiNoContentResponse({
    description: "Direction métier supprimée avec succès",
  })
  @ApiForbiddenResponse({
    description: "Accès refusé - Privilège admin requis",
  })
  @ApiNotFoundResponse({ description: "Direction métier non trouvée" })
  @ApiParam({
    name: "id",
    description: "ID de la direction métier à supprimer",
  })
  async remove(@Param("id") id: string) {
    return await this.businessDivisionService.delete(id);
  }

  @Get(":id")
  @RequiredPermissions([Permission.AppRead])
  @ApiOperation({
    summary: "Rechercher une direction métier par identifiant.",
  })
  @ApiOkResponse({
    description: "Direction métier",
    type: BusinessDivisionDTO,
  })
  @ApiNotFoundResponse({ description: "Direction métier introuvable" })
  @ApiParam({
    name: "id",
    description: "Identifiant de la direction métier recherchée",
  })
  async findById(@Param("id") id: string) {
    return await this.businessDivisionService.findById(id);
  }
}
