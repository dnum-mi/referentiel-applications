import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBody,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { Permission } from "@prisma/client";
import { RequiredPermissions } from "src/common/decorators/required-permissions.decorator";
import { PermissionGuard } from "src/common/guards/permission.guard";
import { UserId } from "src/common/decorators/user-id.decorator";
import { ApiErrorDto } from "src/common/dto/api-error.dto";
import { CreateRoleTypeDto } from "./dto/create-role-type.dto";
import { UpdateRoleTypeDto } from "./dto/update-role-type.dto";
import {
  RoleTypeDetailDto,
  RoleTypeSummaryDto,
  UpdateRolePermissionsDto,
} from "./dto/role-type.dto";
import { RoleMatrixRowDto, UpdateRoleMatrixDto } from "./dto/role-matrix.dto";
import { RoleTypeService } from "./role-type.service";

@ApiTags("roleTypes")
@UseGuards(PermissionGuard)
@Controller("role-types")
export class RoleTypeController {
  constructor(private readonly roleTypeService: RoleTypeService) {}

  @Get()
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Lister tous les types de rôles",
    description:
      "Retourne la liste des types de rôles fonctionnels avec leur code, libellé, description et nombre de types d'acteurs associés.",
  })
  @ApiOkResponse({
    type: RoleTypeSummaryDto,
    isArray: true,
    description: "Liste des types de rôles fonctionnels",
  })
  public async findAll(): Promise<RoleTypeSummaryDto[]> {
    return this.roleTypeService.findAll();
  }

  @Get("permissions/matrix")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({ summary: "Consulter la matrice des permissions par rôle" })
  @ApiOkResponse({ type: RoleMatrixRowDto, isArray: true })
  @ApiForbiddenResponse({
    type: ApiErrorDto,
    description: "Permission GlobalAdminManage requise",
  })
  public getMatrix(): Promise<RoleMatrixRowDto[]> {
    return this.roleTypeService.getMatrix();
  }

  @Patch("permissions/matrix")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Confirmer ensemble les modifications des permissions par rôle",
  })
  @ApiOkResponse({
    type: RoleMatrixRowDto,
    isArray: true,
    description: "Rôles confirmés",
  })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: "Lot ou permissions invalides",
  })
  @ApiForbiddenResponse({
    type: ApiErrorDto,
    description: "Permission GlobalAdminManage requise",
  })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: "ROLE_MATRIX_STALE — actualiser et confirmer le nouvel aperçu",
  })
  public updateMatrix(
    @Body() dto: UpdateRoleMatrixDto,
    @UserId() userId: string,
  ) {
    return this.roleTypeService.updateMatrix(dto, userId);
  }

  @Get(":id")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Consulter le détail d'un type de rôle",
    description:
      "Retourne le détail d'un type de rôle fonctionnel, sa matrice de permissions applicatives et les types d'acteurs associés.",
  })
  @ApiOkResponse({
    type: RoleTypeDetailDto,
    description: "Détail du type de rôle fonctionnel",
  })
  @ApiNotFoundResponse({
    description: "Type de rôle introuvable",
  })
  public async findOne(@Param("id") id: string): Promise<RoleTypeDetailDto> {
    return this.roleTypeService.findOne(id);
  }

  @Patch(":id/permissions")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary:
      "Modifier les permissions applicatives du rôle et journaliser les changements",
  })
  @ApiOkResponse({ type: RoleTypeDetailDto })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: "Champ ou combinaison de permissions invalide",
  })
  @ApiForbiddenResponse({
    type: ApiErrorDto,
    description: "Permission GlobalAdminManage requise",
  })
  @ApiNotFoundResponse({
    type: ApiErrorDto,
    description: "Type de rôle introuvable",
  })
  public updatePermissions(
    @Param("id") id: string,
    @Body() dto: UpdateRolePermissionsDto,
    @UserId() userId: string,
  ) {
    return this.roleTypeService.updatePermissions(id, dto, userId);
  }

  @Delete(":id")
  @HttpCode(204)
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({ summary: "Supprimer un type de rôle libre" })
  @ApiNoContentResponse({
    description: "Type de rôle et matrice de permissions supprimés",
  })
  @ApiForbiddenResponse({
    type: ApiErrorDto,
    description: "Permission GlobalAdminManage requise",
  })
  @ApiNotFoundResponse({
    type: ApiErrorDto,
    description: "ROLE_TYPE_NOT_FOUND — type de rôle introuvable",
  })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description:
      "ROLE_TYPE_SYSTEM pour un rôle système. ROLE_TYPE_IN_USE pour un rôle rattaché, avec l'identifiant, le code et le libellé de chaque type d'acteur dans params.actorTypes, triés par libellé puis par code.",
  })
  public async remove(
    @Param("id") id: string,
    @UserId() userId: string,
  ): Promise<void> {
    await this.roleTypeService.remove(id, userId);
  }

  @Patch(":id")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Modifier le libellé et la description d'un type de rôle",
  })
  @ApiOkResponse({ type: RoleTypeDetailDto })
  @ApiNotFoundResponse({
    type: ApiErrorDto,
    description: "Type de rôle introuvable",
  })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: "Données invalides ou champ non modifiable",
  })
  public async update(
    @Param("id") id: string,
    @Body() dto: UpdateRoleTypeDto,
    @UserId() requestorId: string,
  ): Promise<RoleTypeDetailDto> {
    return this.roleTypeService.update(id, dto, requestorId);
  }

  @Post()
  @HttpCode(201)
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiBody({ type: CreateRoleTypeDto })
  @ApiOperation({
    summary: "Créer un nouveau type de rôle",
    description:
      "Crée un type de rôle fonctionnel avec un code unique et une matrice de permissions initialisée sans aucun droit activé.",
  })
  @ApiCreatedResponse({
    type: RoleTypeDetailDto,
    description: "Type de rôle créé avec succès",
  })
  @ApiConflictResponse({
    description: "Un type de rôle portant ce code existe déjà",
  })
  public async create(
    @Body() dto: CreateRoleTypeDto,
    @UserId() userId: string,
  ): Promise<RoleTypeDetailDto> {
    return this.roleTypeService.create(dto, userId);
  }
}
