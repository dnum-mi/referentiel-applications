import { Injectable, Logger } from "@nestjs/common";
import { Permission, Status, priorityRestart } from "@prisma/client";
import { plainToInstance } from "class-transformer";
import * as ExcelJS from "exceljs";
import { ApplicationService } from "src/applications/application.service";
import { columnLabels } from "src/applications/columnLabels/application-export.columnLabels";
import { sheetLabels } from "src/applications/constants/application-export.sheet-labels";
import { PriorityRestartLabels } from "src/applications/constants/enum-label";
import {
  CreateApplicationDto,
  PatchApplicationDto,
} from "src/applications/dto/create-application.dto";
import { CheckPermissions } from "src/common/service/check-permissions.service";
import { PrismaService } from "src/prisma/prisma.service";
import { Requestor } from "src/user/entities/user.entity";
import {
  jsonListHeader,
  parseExcelList,
} from "src/common/utils/excel-list.util";
import {
  ImportReportDto,
  ImportReportEntryDto,
} from "../dto/import-report.dto";
import {
  buildHeaderIndex,
  insufficientRightsMessage,
  makeCellReader,
  validateImportDto,
} from "../utils/excel.utils";

/** En-têtes (libellés) attendus dans l'onglet « Applications », alignés sur l'export. */
const HEADERS = {
  id: columnLabels.id,
  label: columnLabels.label,
  shortName: columnLabels.shortName,
  logo: columnLabels.logo,
  description: columnLabels.description,
  tags: columnLabels.tags,
  purposes: columnLabels.purposes,
  targetPopulations: columnLabels.targetPopulations,
  priorityRestart: columnLabels.priorityRestart,
} as const;

/** Colonnes sans lesquelles l'onglet ne peut pas être traité. */
const REQUIRED_HEADERS = [HEADERS.id, HEADERS.label];

/** Statut par défaut affecté à une application créée par import (équivalent création API). */
const DEFAULT_CREATE_STATUS: Status = Status.under_construction;

/** Libellé d'export d'une priorité de redémarrage → code enum (résolution de repli). */
const PRIORITY_LABEL_TO_CODE: Record<string, priorityRestart> = Object.entries(
  PriorityRestartLabels,
).reduce(
  (acc, [code, label]) => {
    acc[label] = code as priorityRestart;
    return acc;
  },
  {} as Record<string, priorityRestart>,
);

/**
 * Traitement de l'onglet « Applications » (US #752, phase 3). Toujours traité en premier par
 * l'orchestrateur. Une ligne avec un « Identifiant » met à jour l'application correspondante ;
 * sinon une application est créée. Les contrôles et métadonnées sont identiques à l'API.
 */
@Injectable()
export class ApplicationsSheetProcessor {
  readonly sheetName = sheetLabels.Applications;
  private readonly logger = new Logger(ApplicationsSheetProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly applicationService: ApplicationService,
    private readonly checkPermissions: CheckPermissions,
  ) {}

  async process(
    worksheet: ExcelJS.Worksheet,
    requestor: Requestor,
    report: ImportReportDto,
  ): Promise<void> {
    const headerIndex = buildHeaderIndex(worksheet);
    const missing = REQUIRED_HEADERS.filter((h) => !(h in headerIndex));
    if (missing.length > 0) {
      const message = `Onglet « ${this.sheetName} » non traité : colonnes manquantes (${missing.join(", ")}).`;
      report.logs.push(message);
      this.logger.warn(message);
      return;
    }

    const ambiguous = [
      HEADERS.tags,
      HEADERS.purposes,
      HEADERS.targetPopulations,
    ].filter(
      (header) =>
        header in headerIndex && jsonListHeader(header) in headerIndex,
    );
    if (ambiguous.length > 0) {
      const message = `Onglet « ${this.sheetName} » non traité : colonnes de liste ambiguës (${ambiguous.join(", ")}) ; conserver soit l'en-tête historique, soit l'en-tête JSON v1.`;
      report.logs.push(message);
      this.logger.warn(message);
      return;
    }

    report.summary.processedSheets.push(this.sheetName);

    const jsonLists = {
      tags: jsonListHeader(HEADERS.tags) in headerIndex,
      purposes: jsonListHeader(HEADERS.purposes) in headerIndex,
      targetPopulations:
        jsonListHeader(HEADERS.targetPopulations) in headerIndex,
    };

    for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber++) {
      const getCell = makeCellReader(headerIndex, worksheet.getRow(rowNumber));
      const data = {
        id: getCell(HEADERS.id),
        label: getCell(HEADERS.label),
        shortName: getCell(HEADERS.shortName),
        logo: getCell(HEADERS.logo),
        description: getCell(HEADERS.description),
        tags: getCell(
          jsonLists.tags ? jsonListHeader(HEADERS.tags) : HEADERS.tags,
        ),
        purposes: getCell(
          jsonLists.purposes
            ? jsonListHeader(HEADERS.purposes)
            : HEADERS.purposes,
        ),
        targetPopulations: getCell(
          jsonLists.targetPopulations
            ? jsonListHeader(HEADERS.targetPopulations)
            : HEADERS.targetPopulations,
        ),
        priorityRestart: getCell(HEADERS.priorityRestart),
      };

      // Ligne entièrement vide : ignorée silencieusement.
      if (Object.values(data).every((v) => v === "")) continue;

      try {
        const entry = await this.processRow(
          rowNumber,
          data,
          requestor,
          jsonLists,
        );
        report.entries.push(entry);
        if (entry.status === "created") report.summary.created++;
        else report.summary.updated++;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        report.entries.push({
          sheet: this.sheetName,
          row: rowNumber,
          status: "error",
          identifier: data.label || data.id || undefined,
          message,
        });
        report.summary.errors++;
        this.logger.warn(
          `Ligne ${rowNumber} (${this.sheetName}) en erreur : ${message}`,
        );
      }
    }
  }

  private async processRow(
    row: number,
    data: {
      id: string;
      label: string;
      shortName: string;
      logo: string;
      description: string;
      tags: string;
      purposes: string;
      targetPopulations: string;
      priorityRestart: string;
    },
    requestor: Requestor,
    jsonLists: Record<"tags" | "purposes" | "targetPopulations", boolean>,
  ): Promise<ImportReportEntryDto & { status: "created" | "updated" }> {
    const identifier = data.label || data.id;

    const baseFields = this.compact({
      label: data.label || undefined,
      shortName: data.shortName || undefined,
      logo: data.logo || undefined,
      description: data.description || undefined,
      tags: data.tags
        ? parseExcelList(data.tags, jsonLists.tags, HEADERS.tags)
        : undefined,
      purposes: data.purposes
        ? parseExcelList(data.purposes, jsonLists.purposes, HEADERS.purposes)
        : undefined,
      targetPopulations: data.targetPopulations
        ? parseExcelList(
            data.targetPopulations,
            jsonLists.targetPopulations,
            HEADERS.targetPopulations,
          )
        : undefined,
      priorityRestart: this.resolvePriority(data.priorityRestart),
    });

    if (data.id) {
      const existing = await this.prisma.application.findUnique({
        where: { id: data.id },
        select: { id: true },
      });
      if (!existing) {
        throw new Error(`Application introuvable (id=${data.id}).`);
      }

      // Droits applicatifs (portée incluse) sur CETTE application, comme l'API `PATCH`.
      // La protection des champs (ex. priorité de redémarrage) est faite par `update`.
      const allowed = await this.checkPermissions.can(
        [Permission.AppWrite],
        requestor,
        data.id,
      );
      if (!allowed) {
        throw new Error(insufficientRightsMessage("AppWrite", data.id));
      }

      const dto = plainToInstance(PatchApplicationDto, baseFields);
      await validateImportDto(dto);
      await this.applicationService.update({
        applicationId: data.id,
        data: dto,
        requestor,
      });
      return { sheet: this.sheetName, row, status: "updated", identifier };
    }

    // Création : permission globale `CreateApplication`, comme l'API `POST /applications`.
    const allowed = await this.checkPermissions.can(
      [Permission.CreateApplication],
      requestor,
    );
    if (!allowed) {
      throw new Error(insufficientRightsMessage("CreateApplication"));
    }

    const dto = plainToInstance(CreateApplicationDto, {
      ...baseFields,
      // `createApplication` transmet `tags` tel quel à `findByNames` (sans défaut) : on garantit
      // un tableau à la création pour ne pas déréférencer `undefined`.
      tags: baseFields.tags ?? [],
      status: { status: DEFAULT_CREATE_STATUS },
    });
    await validateImportDto(dto);
    await this.applicationService.createApplication(requestor, dto);
    return { sheet: this.sheetName, row, status: "created", identifier };
  }

  /** Résout la priorité de redémarrage par code (« R0 ») puis par libellé d'export. */
  private resolvePriority(value: string): priorityRestart | undefined {
    if (!value) return undefined;
    if (Object.hasOwn(priorityRestart, value)) return value as priorityRestart;
    if (Object.hasOwn(PRIORITY_LABEL_TO_CODE, value)) {
      return PRIORITY_LABEL_TO_CODE[value];
    }
    throw new Error(
      `Colonne « ${HEADERS.priorityRestart} » : valeur invalide « ${value} ».`,
    );
  }

  /** Retire les clés `undefined` pour ne pas remonter de valeurs vides à la validation. */
  private compact<T extends Record<string, unknown>>(obj: T): Partial<T> {
    return Object.fromEntries(
      Object.entries(obj).filter(([, v]) => v !== undefined),
    ) as Partial<T>;
  }
}
