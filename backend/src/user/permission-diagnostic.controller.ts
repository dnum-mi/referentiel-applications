import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { Permission } from "@prisma/client";
import { RequiredPermissions } from "src/common/decorators/required-permissions.decorator";
import { PermissionGuard } from "src/common/guards/permission.guard";
import {
  PermissionDiagnosticDto,
  PermissionDiagnosticQueryDto,
} from "./dto/permission-diagnostic.dto";
import { PermissionDiagnosticService } from "./permission-diagnostic.service";

@ApiTags("permission-diagnostics")
@Controller("permission-diagnostics")
@UseGuards(PermissionGuard)
export class PermissionDiagnosticController {
  constructor(private readonly service: PermissionDiagnosticService) {}

  @Get()
  @RequiredPermissions([Permission.GlobalAdminManage])
  @ApiOperation({
    summary: "Expliquer les droits d’un compte sur une application",
    description:
      "Consultation seule, réservée à l’administration globale. Les restrictions propres à une session, une impersonation ou un jeton ne sont pas simulées.",
  })
  @ApiOkResponse({ type: PermissionDiagnosticDto })
  @ApiForbiddenResponse({ description: "Administration globale requise" })
  @ApiNotFoundResponse({ description: "Utilisateur ou application absent" })
  @ApiConflictResponse({
    description: "Droits modifiés pendant le calcul : actualiser",
  })
  inspect(
    @Query() query: PermissionDiagnosticQueryDto,
  ): Promise<PermissionDiagnosticDto> {
    return this.service.inspect(query.userId, query.applicationId);
  }
}
