import {
  BadRequestException,
  Controller,
  Logger,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { Permission } from "@prisma/client";
import { RequiredPermissions } from "src/common/decorators/required-permissions.decorator";
import { PermissionGuard } from "src/common/guards/permission.guard";
import { User } from "src/common/decorators/user.decorator";
import { Requestor } from "src/user/entities/user.entity";
import { ImportReportDto } from "./dto/import-report.dto";
import { ExcelImportService } from "./excel-import.service";

@ApiTags("Import")
@UseGuards(PermissionGuard)
@Controller("import")
export class ImportController {
  constructor(private readonly excelImportService: ExcelImportService) {}

  @Post("excel")
  @RequiredPermissions([Permission.GlobalAdminManage])
  @UseInterceptors(FileInterceptor("file"))
  @ApiConsumes("multipart/form-data")
  @ApiOperation({
    summary: "Importer des données depuis un fichier Excel",
    description: `Importe ou met à jour des données en masse à partir d'un fichier Excel
au même format que l'export (un onglet par table). L'onglet « Applications » est toujours traité
en premier, puis les onglets pris en charge (« Hébergements », « Acteurs », « Conformités ») ;
les autres sont ignorés. Pour chaque ligne, la présence de l'identifiant déclenche une mise à jour,
sinon une création. Les contrôles et les métadonnées sont identiques à ceux de l'API. Un rapport
d'exécution est retourné.`,
  })
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        file: { type: "string", format: "binary" },
      },
      required: ["file"],
    },
  })
  @ApiOkResponse({
    description: "Rapport d'exécution de l'import",
    type: ImportReportDto,
  })
  public async importExcel(
    @UploadedFile()
    file:
      | { buffer: Buffer; originalname: string; mimetype: string }
      | undefined,
    @User() requestor: Requestor,
  ): Promise<ImportReportDto> {
    if (!file) {
      throw new BadRequestException({
        code: "FILE_REQUIRED",
        message: "No file was provided.",
      });
    }
    const isXlsx =
      file.originalname?.toLowerCase().endsWith(".xlsx") ||
      file.mimetype ===
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    if (!isXlsx) {
      throw new BadRequestException({
        code: "XLSX_REQUIRED",
        message: "The file must be an Excel workbook (.xlsx).",
      });
    }
    Logger.log({
      message: "Début de l'import Excel",
      userId: requestor.id,
      action: "import",
    });
    // #2292 : plus de `catch` fourre-tout ici. Il renvoyait au client le message de n'importe
    // quelle erreur interne en 400. Les refus attendus (classeur illisible) sont désormais des
    // exceptions typées levées par le service ; les erreurs par ligne restent collectées dans le
    // rapport d'import, et l'imprévu relève du filtre global.
    return this.excelImportService.importFromExcel(file.buffer, requestor);
  }
}
