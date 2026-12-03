import {
  Controller,
  ForbiddenException,
  Get,
  Query,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import {
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { Permission } from "@prisma/client";
import { RequiredPermissions } from "src/common/decorators/required-permissions.decorator";
import { User } from "src/common/decorators/user.decorator";
import { PaginatedResponseDto } from "src/common/dto";
import { PermissionGuard } from "src/common/guards/permission.guard";
import { CheckPermissions } from "src/common/service/check-permissions.service";
import type { Requestor } from "src/user/entities/user.entity";
import {
  EndOfLifeApplicationDto,
  EndOfLifeFiltersDto,
} from "./dto/end-of-life.dto";
import { EndOfLifeService } from "./end-of-life.service";

/**
 * #2801 : la capacité globale TechnologyList ouvre la vue transverse ;
 * TechnologyRead reste réservé aux fiches applicatives. Le service borne la
 * requête au périmètre du principal effectif, y compris en délégation.
 */
@ApiTags("Technologies")
@Controller("technologies")
@UseGuards(PermissionGuard)
export class EndOfLifeController {
  constructor(
    private readonly endOfLifeService: EndOfLifeService,
    private readonly checkPermissions: CheckPermissions,
  ) {}

  @Get("end-of-life/export")
  @RequiredPermissions([Permission.TechnologyList])
  @ApiOperation({
    summary: "Exporter la vue Technologies en Excel",
    description:
      "Exige les deux capacités TechnologyList et DataExport. Applique les mêmes filtres, recherche, tri et périmètre que la vue transverse. Toutes les applications correspondantes sont exportées : page et pageSize sont ignorés. Les dates proviennent des données déjà enregistrées.",
  })
  @ApiOkResponse({
    description: "Export Excel des technologies",
    content: {
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
        schema: { type: "string", format: "binary" },
      },
    },
  })
  @ApiForbiddenResponse({
    description:
      "Capacité TechnologyList ou DataExport absente, rôle ou périmètre non autorisé",
  })
  async exportEndOfLifeApplications(
    @Query() filters: EndOfLifeFiltersDto,
    @User() requestor: Requestor,
  ): Promise<StreamableFile> {
    // PermissionGuard accepte une permission parmi celles de son décorateur.
    // Le contrôle distinct impose DataExport EN PLUS de TechnologyList.
    if (
      !(await this.checkPermissions.can([Permission.DataExport], requestor))
    ) {
      throw new ForbiddenException({
        code: "DATA_EXPORT_FORBIDDEN",
        params: { permission: "DataExport" },
        message: "The DataExport permission is required.",
      });
    }
    const buffer = await this.endOfLifeService.exportApplications(
      filters,
      requestor,
    );
    return new StreamableFile(buffer, {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      disposition: 'attachment; filename="technologies_export.xlsx"',
    });
  }

  @Get("end-of-life")
  @RequiredPermissions([Permission.TechnologyList])
  @ApiOperation({
    summary: "Technologies utilisées par les applications, fins de vie ou non",
    description:
      "Vue transverse accessible avec la capacité TechnologyList aux lecteurs, contributeurs et administrateurs. Cette capacité est accordée par défaut aux administrateurs, avec ou sans périmètre, et doit être attribuée explicitement aux lecteurs et contributeurs. Les applications sont limitées au périmètre fonctionnel de l'utilisateur lorsqu'il en possède un. Par défaut, la liste retient celles dont au moins une technologie est en fin de vie, proche de sa fin de vie (moins de 6 mois) ou sortie du support actif. Filtrable par statut (`eol`, `eol-soon`, `eoas-passed`, partitionnant), par organisation et par recherche libre. Le filtre `all` inclut les technologies saines sans élargir le périmètre autorisé.",
  })
  @ApiOkResponse({
    description: "Liste paginée des applications concernées",
    type: PaginatedResponseDto.of(EndOfLifeApplicationDto),
  })
  @ApiForbiddenResponse({
    description: "Capacité Technologie absente, rôle ou périmètre non autorisé",
  })
  async findEndOfLifeApplications(
    @Query() filters: EndOfLifeFiltersDto,
    @User() requestor: Requestor,
  ) {
    return this.endOfLifeService.findApplications(filters, requestor);
  }
}
