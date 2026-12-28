import {
  BadRequestException,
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
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import { Permission, RelationType } from "@prisma/client";
import { RequiredPermissions } from "src/common/decorators/required-permissions.decorator";
import { PermissionGuard } from "src/common/guards/permission.guard";
import { User } from "src/common/decorators/user.decorator";
import { Requestor } from "src/user/entities/user.entity";
import {
  DeclareSuccessorDto,
  RelationApplicationDto,
  RelationDto,
  RelationGraphDto,
  UpdateRelationDto,
} from "./application/dto/relation-application.dto";
import { RelationService } from "./relation.service";

@ApiTags("relation")
@UseGuards(PermissionGuard)
@ApiParam({
  name: "applicationId",
  description: "ID de l'application",
  type: String,
})
@Controller("applications/:applicationId/relations")
export class RelationController {
  constructor(private readonly relationService: RelationService) {}

  @Post()
  @RequiredPermissions([Permission.RelationWrite])
  @HttpCode(201)
  @ApiCreatedResponse({
    type: RelationDto,
    description: "Relation créée avec succès",
  })
  @ApiOperation({
    summary: "Créer une nouvelle relation",
    description: "Permet de créer une relation entre deux applications.",
  })
  create(
    @Param("applicationId") applicationId: string,
    @Body() dto: RelationApplicationDto,
    @User() requestor: Requestor,
  ): Promise<RelationDto> {
    return this.relationService.create(applicationId, dto, requestor);
  }

  @Post("successor")
  @RequiredPermissions([Permission.RelationWrite])
  @ApiOperation({ summary: "Déclarer le successeur de cette application" })
  @ApiCreatedResponse({ type: RelationDto, description: "Succession déclarée" })
  @ApiForbiddenResponse({
    description: "Droit RelationWrite requis sur l’application remplacée",
  })
  declareSuccessor(
    @Param("applicationId") applicationId: string,
    @Body() dto: DeclareSuccessorDto,
    @User() requestor: Requestor,
  ): Promise<RelationDto> {
    if (dto.successorId === applicationId) {
      throw new BadRequestException({
        code: "SELF_SUCCESSOR",
        message: "An application cannot be its own successor.",
      });
    }
    return this.relationService.create(
      dto.successorId,
      {
        applicationTargetId: applicationId,
        type: RelationType.in_replacement_of,
        mediationServiceId: dto.mediationServiceId ?? null,
      },
      requestor,
    );
  }

  @Get()
  @RequiredPermissions([Permission.RelationRead])
  @ApiOkResponse({
    description: "Liste des relations trouvées",
    type: RelationDto,
    isArray: true,
  })
  @ApiOperation({
    summary: "Récupérer toutes les relations d'une application",
    description:
      "Renvoie la liste de toutes les relations d'une application donnée.",
  })
  findAll(
    @User() requestor: Requestor,
    @Param("applicationId") applicationId: string,
  ): Promise<RelationDto[]> {
    return this.relationService.findAllForApplicationSource(
      applicationId,
      requestor,
    );
  }

  @Get("graph")
  @RequiredPermissions([Permission.RelationRead])
  @ApiOkResponse({
    description: "Graphe des relations de l'application",
    type: RelationGraphDto,
  })
  @ApiOperation({
    summary: "Récupérer le graphe des relations d'une application",
    description:
      "Renvoie un graphe des relations de l'application avec possibilité de limiter la profondeur. Les applications supprimées sont exclues.",
  })
  @ApiQuery({
    name: "depth",
    description:
      "Profondeur maximale de traversée du graphe (par défaut: 2, max: 100)",
    required: false,
    type: Number,
  })
  getRelationGraph(
    @User() requestor: Requestor,
    @Param("applicationId") applicationId: string,
    @Query("depth") depth?: number,
  ): Promise<RelationGraphDto> {
    const maxDepth = depth ? Math.max(1, Math.min(Number(depth), 100)) : 1;
    return this.relationService.getRelationGraph(
      applicationId,
      maxDepth,
      requestor,
    );
  }

  @Get(":id")
  @RequiredPermissions([Permission.RelationRead])
  @ApiOperation({
    summary: "Récupérer une relation par son identifiant unique",
  })
  @ApiOkResponse({
    type: RelationDto,
    description: "Relation trouvée avec succès",
  })
  @ApiParam({ name: "id", description: "Identifiant unique de la relation" })
  async findOne(
    @User() requestor: Requestor,
    @Param("id") id: string,
    @Param("applicationId") applicationId: string,
  ): Promise<RelationDto> {
    return this.relationService.findOne(id, applicationId, requestor);
  }

  @Patch(":id")
  @RequiredPermissions([Permission.RelationWrite])
  @ApiOperation({ summary: "Mettre à jour une relation" })
  @ApiParam({
    name: "id",
    description: "Identifiant unique de la relation à mettre à jour",
  })
  @ApiOkResponse({
    type: RelationDto,
    description: "Relation mise à jour avec succès",
  })
  update(
    @User() requestor: Requestor,
    @Param("id") id: string,
    @Param("applicationId") applicationId: string,
    @Body() dto: UpdateRelationDto,
  ): Promise<RelationDto> {
    return this.relationService.update(id, applicationId, dto, requestor);
  }

  @Delete(":id")
  @RequiredPermissions([Permission.RelationWrite])
  @ApiOperation({ summary: "Supprimer une relation" })
  @HttpCode(204)
  @ApiNoContentResponse({
    description: "Relation supprimée avec succès",
  })
  @ApiParam({
    name: "id",
    description: "Identifiant unique de la relation à supprimer",
  })
  async delete(
    @User() requestor: Requestor,
    @Param("id") id: string,
    @Param("applicationId") applicationId: string,
  ): Promise<void> {
    return this.relationService.delete(id, applicationId, requestor);
  }
}
