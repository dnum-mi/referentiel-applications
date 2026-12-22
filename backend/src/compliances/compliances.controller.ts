import { User } from "src/common/decorators/user.decorator";
import type { Requestor } from "src/user/entities/user.entity";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBadGatewayResponse,
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from "@nestjs/swagger";
import { Permission } from "@prisma/client";
import { ApiErrorDto } from "src/common/dto/api-error.dto";
import { RequiredPermissions } from "src/common/decorators/required-permissions.decorator";
import { PermissionGuard } from "src/common/guards/permission.guard";
import { UserId } from "../common/decorators/user-id.decorator";
import { CompliancesService } from "./compliances.service";
import {
  ComplianceDto,
  CreateComplianceDto,
} from "./dto/create-compliance.dto";
import { UpdateComplianceDto } from "./dto/update-compliance.dto";
import { detectCompliances } from "./utils/compliance.utils";
import { COMPLIANCE_METADATA_FIELDS } from "./constants/compliance-metadata.constants";

@ApiTags("Compliances")
@Controller("compliances")
export class ComplianceController {
  constructor(private readonly complianceService: CompliancesService) {}

  @Get("count")
  @ApiOperation({
    summary:
      "Récupérer le nombre total de conformités sur les applications visibles",
  })
  @ApiOkResponse({
    description: "Nombre total de conformités",
    type: Number,
  })
  public countAllCompliances(@User() requestor: Requestor): Promise<number> {
    return this.complianceService.count(requestor);
  }
}

@ApiTags("Compliances")
@UseGuards(PermissionGuard)
@Controller("applications/:applicationId/compliances")
export class ApplicationCompliancesController {
  constructor(private readonly compliancesService: CompliancesService) {}

  @Post()
  @RequiredPermissions([Permission.ComplianceWrite])
  @ApiOperation({ summary: "Créer une conformité pour une application" })
  @HttpCode(200)
  @ApiOkResponse({
    description: "Conformité créée ou mise à jour",
    type: ComplianceDto,
  })
  @ApiParam({
    name: "applicationId",
    description: "Identifiant de l’application",
  })
  async create(
    @UserId() userId: string,
    @Body() createComplianceDto: CreateComplianceDto,
    @Param("applicationId") applicationId: string,
  ) {
    const sections = detectCompliances(Object.keys(createComplianceDto));
    const sectionSuffix = sections.length ? ` (${sections.join(", ")})` : "";
    return await this.compliancesService.createOrUpdateByApplicationId(
      applicationId,
      createComplianceDto,
      {
        applicationId,
        metadata: {
          userId,
          gender: "de la conformité",
          getColumn: () => sectionSuffix,
          entity: "complianceId",
        },
      },
    );
  }

  @Get()
  @RequiredPermissions([Permission.ComplianceRead])
  @ApiOperation({ summary: "Consulter la conformité d’une application" })
  @ApiOkResponse({
    description: "Conformité trouvée",
    type: ComplianceDto,
  })
  @ApiParam({
    name: "applicationId",
    description: "Identifiant de l’application",
  })
  async findOne(@Param("applicationId") applicationId: string) {
    return this.compliancesService.findByApplicationId(applicationId);
  }

  @Patch()
  @RequiredPermissions([Permission.ComplianceWrite])
  @ApiOperation({ summary: "Modifier la conformité d’une application" })
  @ApiOkResponse({
    description: "Conformité mise à jour",
    type: ComplianceDto,
  })
  @ApiParam({
    name: "applicationId",
    description: "Identifiant de l’application",
  })
  async update(
    @UserId() userId: string,
    @Param("applicationId") applicationId: string,
    @Body() updateComplianceDto: UpdateComplianceDto,
  ) {
    const sections = detectCompliances(Object.keys(updateComplianceDto));
    const sectionSuffix = sections.length ? ` (${sections.join(", ")})` : "";

    return this.compliancesService.createOrUpdateByApplicationId(
      applicationId,
      updateComplianceDto,
      {
        applicationId,
        metadata: {
          userId,
          gender: "de la conformité",
          entity: "complianceId",
          getColumn: () => sectionSuffix,
          fields: COMPLIANCE_METADATA_FIELDS,
        },
      },
    );
  }

  @Post("ecoindex/scan")
  @RequiredPermissions([Permission.ComplianceWrite])
  @ApiOperation({
    summary: "Calculer et enregistrer le score EcoIndex pour cette application",
  })
  @HttpCode(200)
  @ApiOkResponse({
    description: "Score EcoIndex calculé et enregistré avec succès",
    type: ComplianceDto,
  })
  @ApiConflictResponse({
    description:
      "La cible EcoIndex a été modifiée ou supprimée pendant le calcul. Résultat ignoré. Vérifiez l’URL actuelle puis relancez le calcul.",
    type: ApiErrorDto,
  })
  @ApiBadGatewayResponse({
    description:
      "Le site cible est injoignable ou a renvoyé une erreur : le score n'a pas pu être calculé.",
    type: ApiErrorDto,
  })
  @ApiParam({
    name: "applicationId",
    description: "Identifiant de l’application",
  })
  async scanEcoIndex(@Param("applicationId") applicationId: string) {
    return this.compliancesService.calculateAndStoreLatestEcoIndex(
      applicationId,
    );
  }
}
