import { ActorTransferService } from "./actor-transfer.service";
import {
  ActorTransferPreviewDto,
  ConfirmActorTransferDto,
  ManagedActorTypeDto,
  PreviewActorTransferDto,
} from "./dto/actor-transfer.dto";
import {
  ConfirmRoleDto,
  PreviewRoleDto,
  RoleReassignmentPreviewDto,
} from "./dto/role-reassignment.dto";
import { RoleReassignmentService } from "./role-reassignment.service";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Logger,
  Param,
  ParseArrayPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBody,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { ActorType, Permission } from "@prisma/client";
import { RequiredPermissions } from "src/common/decorators/required-permissions.decorator";
import { UserId } from "src/common/decorators/user-id.decorator";
import { ApiErrorDto } from "src/common/dto/api-error.dto";
import { PaginatedResponseDto } from "src/common/dto";
import { PermissionGuard } from "src/common/guards/permission.guard";
import { ActorTypeService } from "./actorType.service";
import { ActorTypeFiltersDto } from "./dto/actor-type-filters.dto";
import {
  ActorTypeDto,
  CreateActorTypeDto,
  PatchActorTypeDto,
} from "./dto/actorType.dto";
import { AppPermsMatrixHistoryDto } from "./dto/app-perms-matrix-history.dto";
import { AppPermsDto } from "./dto/app-perms-matrix.dto";
import { InheritedPermissionsDto } from "./dto/inherited-permissions.dto";

/**
 * Controller la gestion des types d'acteur
 * Permet de créer, mettre à jour, modifier
 */
@ApiTags("actorTypes")
@UseGuards(PermissionGuard)
@Controller("actorTypes")
export class ActorTypeController {
  constructor(
    private readonly actorTypeService: ActorTypeService,
    private readonly reassignment: RoleReassignmentService,
    private readonly transfer: ActorTransferService,
  ) {}

  /**
   * Crée un nouveau type d'acteur
   * Cette méthode permet de créer un type d'acteur en utilisant les données fournies
   *
   * @param CreateActorTypeDto Les données nécessaires pour créer un nouveau type d'acteur
   *
   * @returns Le nouveau type d'acteur créé
   * @throws BadRequestException Si le token est invalide ou l'identifiant utilisateur est manquant
   */
  @Post()
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiBody({ type: CreateActorTypeDto })
  @ApiOperation({
    summary: "Créer un nouveau type d’acteur",
    description: `
**Cet endpoint permet de créer un type d’acteur complet**

Vous devez fournir les informations suivantes :
- **code**: Le code du type d’acteur
- **label**: Le libellé du type d’acteur
- **description**: La description du type d’acteur
- **roleTypeId**: Un type de rôle existant, obligatoire (aucune matrice propre n’est créée)
    `,
  })
  @ApiBadRequestResponse({
    type: ApiErrorDto,
    description: "Rôle absent, inconnu ou demande invalide",
  })
  @HttpCode(201)
  @ApiCreatedResponse({
    description: "type d’acteur créé avec succès",
    type: ActorTypeDto,
  })
  public async create(
    @Body() dto: CreateActorTypeDto,
    @UserId() userId: string,
  ) {
    return this.actorTypeService.createWithRole(dto, userId);
  }

  @Get("/perms-matrix")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Récupérer la matrice des permissions",
    description:
      "Cet endpoint permet de récupérer la matrice des permissions pour les types d’acteurs.",
  })
  @ApiOkResponse({
    type: AppPermsDto,
    isArray: true,
    description: "Liste les types d’acteurs par id et de leurs permissions",
  })
  public async getMatrix(): Promise<AppPermsDto[]> {
    return this.actorTypeService.getPermsMatrix();
  }

  @Get("/perms-matrix/history")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Consulter le journal des habilitations",
    description:
      "Rôles, droits et rattachements, avec la date, l’auteur et les valeurs avant et après chaque modification.",
  })
  @ApiOkResponse({
    type: AppPermsMatrixHistoryDto,
    isArray: true,
    description: "Historique des modifications de la matrice des permissions",
  })
  public async getMatrixHistory(): Promise<AppPermsMatrixHistoryDto[]> {
    return this.actorTypeService.getPermsMatrixHistory();
  }

  /**
   * Récupère un type d'acteur spécifique par son ID
   *
   * @param id L'identifiant du type d'acteur à récupérer
   *
   * @returns Le type d'acteur correspondant à l'ID spécifié
   * @throws NotFoundException Si le type d'acteur n'est pas trouvée
   */
  @Get(":id/inherited-permissions")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({ summary: "Consulter les droits hérités d'un type d'acteur" })
  @ApiOkResponse({ type: InheritedPermissionsDto })
  public async inheritedPermissions(
    @Param("id") id: string,
  ): Promise<InheritedPermissionsDto> {
    return this.actorTypeService.getInheritedPermissions(id);
  }

  @Get(":id")
  @ApiOkResponse({
    type: ActorTypeDto,
    description: "Récupère un type d’acteur spécifique par ID",
  })
  @ApiOperation({
    summary: "Récupérer un type d’acteur spécifique par ID",
    description:
      "Cet endpoint permet de récupérer les détails complets d'un type d’acteur en fonction de son identifiant unique.",
  })
  public async findOne(@Param("id") id: string): Promise<ActorType> {
    return this.actorTypeService.findOne(id);
  }

  @Patch("/perms-matrix")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Mettre à jour la matrice des permissions",
    description:
      "Cet endpoint permet de mettre à jour la matrice des permissions pour les types d’acteurs.",
  })
  @ApiOkResponse({
    type: AppPermsDto,
    isArray: true,
    description: "Met à jour la matrice des permissions",
  })
  @ApiBody({
    type: AppPermsDto,
    isArray: true,
    description:
      "Liste des permissions à mettre à jour pour les types d’acteurs",
  })
  public async updateMatrix(
    @Body(
      new ParseArrayPipe({
        items: AppPermsDto,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    )
    appPermsMatrix: AppPermsDto[],
    @UserId() requestorId: string,
  ): Promise<AppPermsDto[]> {
    return this.actorTypeService.updatePermsMatrix(appPermsMatrix, requestorId);
  }

  @Get()
  @ApiOperation({
    summary: "Récupérer tous les types d’acteurs",
    description:
      "Cet endpoint permet de récupérer la liste de tous les types d’acteurs disponibles. Le type d'acteur système (droits par défaut d'un non-acteur) est exclu par défaut ; utiliser `includeSystem=true` pour l'inclure (ex. matrice des permissions).",
  })
  @ApiOkResponse({
    description: "Liste les types d’acteurs",
    type: PaginatedResponseDto.of(ActorTypeDto),
  })
  public async findAll(@Query() filters: ActorTypeFiltersDto) {
    return this.actorTypeService.findAll(filters);
  }

  /**
   * Met à jour les informations d'un type d’acteur
   *
   * @param id L'identifiant du type d'acteur à mettre à jour
   * @param actorTypeToUpdate Les nouvelles données du type d'acteur à mettre à jour
   *
   * @returns Le type d'acteur mis à jour
   */
  @Patch(":id")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Mettre à jour un type d’acteur",
    description: `
Cet endpoint permet de mettre à jour un type d’acteur existant
Vous devez fournir l'identifiant du type d’acteur dans l'URL et les nouvelles données dans le corps de la requête
Les données de mise à jour doivent correspondre aux champs
    `,
  })
  @ApiOkResponse({
    type: PatchActorTypeDto,
    description: "Type d’acteur mis à jour avec succès",
  })
  public async update(
    @Param("id") id: string,
    @Body() actorTypeToUpdate: PatchActorTypeDto,
  ): Promise<PatchActorTypeDto> {
    Logger.log({
      message: "Début de la modification du type d’acteur ",
      actorTypeToUpdate,
      action: "patch",
    });

    return this.actorTypeService.update(id, actorTypeToUpdate);
  }

  @Delete(":id")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({ summary: "Supprimer un type d’acteur" })
  @HttpCode(204)
  @ApiNoContentResponse({
    description: "Type d’acteur supprimé avec succès",
  })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description:
      "Type d'acteur encore utilisé : réaffecter ou retirer les acteurs concernés avant de réessayer",
  })
  public async delete(@Param("id") id: string, @UserId() userId: string) {
    return this.actorTypeService.delete(id, { userId });
  }
  @Post(":id/role/preview")
  @HttpCode(200)
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary:
      "Prévisualiser les droits et affectations concernés par un changement de rôle",
  })
  @ApiOkResponse({ type: RoleReassignmentPreviewDto })
  @ApiNotFoundResponse({ description: "Type d’acteur ou rôle introuvable" })
  @ApiConflictResponse({ description: "Rôle déjà associé" })
  previewRole(@Param("id") id: string, @Body() dto: PreviewRoleDto) {
    return this.reassignment.preview(id, dto.roleTypeId);
  }

  @Patch(":id/role")
  @HttpCode(204)
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({ summary: "Confirmer le changement de rôle prévisualisé" })
  @ApiNotFoundResponse({ description: "Type d’acteur ou rôle introuvable" })
  @ApiNoContentResponse({
    description: "Rôle remplacé et modification journalisée",
  })
  @ApiConflictResponse({
    description: "Prévisualisation périmée ou rôle déjà associé",
  })
  confirmRole(
    @Param("id") id: string,
    @Body() dto: ConfirmRoleDto,
    @UserId() userId: string,
  ) {
    return this.reassignment.confirm(id, dto, userId);
  }

  @Get("admin/list")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({ summary: "Lister les types avec leur nombre d’affectations" })
  @ApiOkResponse({ type: ManagedActorTypeDto, isArray: true })
  managedTypes() {
    return this.transfer.list();
  }

  @Post(":id/actors/preview")
  @HttpCode(200)
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Prévisualiser la réaffectation des acteurs vers un autre type",
  })
  @ApiOkResponse({ type: ActorTransferPreviewDto })
  previewTransfer(
    @Param("id") id: string,
    @Body() dto: PreviewActorTransferDto,
  ) {
    return this.transfer.preview(id, dto);
  }

  @Patch(":id/actors")
  @HttpCode(204)
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary:
      "Réaffecter tous les acteurs et éventuellement supprimer le type source",
  })
  @ApiNoContentResponse({ description: "Réaffectation journalisée" })
  @ApiConflictResponse({
    type: ApiErrorDto,
    description: "Aperçu périmé, type vide ou doublon",
  })
  confirmTransfer(
    @Param("id") id: string,
    @Body() dto: ConfirmActorTransferDto,
    @UserId() userId: string,
  ) {
    return this.transfer.confirm(id, dto, userId);
  }
}
