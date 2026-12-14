import type {
  ImportReportDto,
  ImportReportEntryDto,
} from "../dto/import-report.dto";
import type { Logger } from "@nestjs/common";
import type { Permission } from "@prisma/client";
import type { CheckPermissions } from "src/common/service/check-permissions.service";
import type { PrismaService } from "src/prisma/prisma.service";
import type { Requestor } from "src/user/entities/user.entity";
import { PERMISSIONS_LABELS } from "src/permissions/permission-labels";
import { validate } from "class-validator";
import * as ExcelJS from "exceljs";

/** Convertit une valeur de cellule exceljs en chaîne nettoyée (gère hyperliens, richText, formules). */
export function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  const obj = value as {
    text?: string;
    hyperlink?: string;
    result?: unknown;
    richText?: { text: string }[];
  };
  if (typeof obj.text === "string") return obj.text.trim();
  if (Array.isArray(obj.richText)) {
    return obj.richText
      .map((part) => part.text)
      .join("")
      .trim();
  }
  if (obj.result !== undefined && obj.result !== null) {
    const { result } = obj;
    if (result instanceof Date) return result.toISOString();
    if (typeof result === "object") return JSON.stringify(result).trim();
    return String(result).trim();
  }

  return "";
}

/** Indexe la ligne d'en-tête : libellé de colonne → numéro de colonne (1-based). */
export function buildHeaderIndex(
  worksheet: ExcelJS.Worksheet,
): Record<string, number> {
  const headerRow = worksheet.getRow(1);
  const index: Record<string, number> = {};
  headerRow.eachCell((cell, colNumber) => {
    const label = cellToString(cell.value);
    if (label) index[label] = colNumber;
  });
  return index;
}

/** Vérifie les colonnes indispensables avant de commencer l’import d’un onglet. */
export function requiredHeaderIndex(
  worksheet: ExcelJS.Worksheet,
  required: readonly string[],
  sheetName: string,
  logs: string[],
  logger: Pick<Logger, "warn">,
) {
  const index = buildHeaderIndex(worksheet);
  const missing = required.filter((label) => !(label in index));
  if (!missing.length) return index;
  const message = `Onglet « ${sheetName} » non traité : colonnes manquantes (${missing.join(", ")}).`;
  logs.push(message);
  logger.warn(message);
  return null;
}

/** Lecteur de cellule par libellé de colonne pour une ligne donnée. */
export function makeCellReader(
  headerIndex: Record<string, number>,
  row: ExcelJS.Row,
): (header: string) => string {
  return (header: string) => {
    const col = headerIndex[header];
    if (!col) return "";
    return cellToString(row.getCell(col).value);
  };
}

/** « Oui »/« Non » (insensible à la casse) → booléen ; vide → undefined ; inconnu → erreur. */
export function coerceOuiNon(
  value: string,
  column: string,
): boolean | undefined {
  const normalized = value.trim().toLowerCase();
  if (normalized === "") return undefined;
  if (normalized === "oui" || normalized === "true") return true;
  if (normalized === "non" || normalized === "false") return false;
  throw new Error(
    `Colonne « ${column} » : valeur invalide « ${value} » (attendu : Oui/Non/true/false).`,
  );
}

/** Chaîne numérique → nombre ; vide → undefined (NaN laissé pour échec de validation). */
export function coerceNumber(value: string): number | undefined {
  if (value.trim() === "") return undefined;
  return Number(value);
}

/** Date (cellule déjà convertie en ISO par cellToString) → chaîne ISO ; vide → undefined. */
export function coerceDate(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  // Si ce n'est pas déjà une date ISO, tenter une conversion ; sinon laisser tel quel
  // pour que la validation @IsDateString rejette une valeur invalide.
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? trimmed : parsed.toISOString();
}

/**
 * Motif explicite consigné dans le rapport quand une ligne est refusée faute de droits
 * suffisants (US #1890). Reprend le nom de la permission exigée et, le cas échéant, l'application
 * concernée — pour distinguer un refus de droits d'une erreur générique.
 */
export function insufficientRightsMessage(
  permission: Permission,
  applicationId?: string,
): string {
  const scope = applicationId ? ` sur l'application ${applicationId}` : "";
  return `Droits insuffisants : permission « ${PERMISSIONS_LABELS[permission]} » requise${scope}.`;
}

/** Vérifie la cible et les droits du demandeur sur l’application de cette ligne avant toute écriture. */
export async function assertApplicationAccess(
  prisma: PrismaService,
  checkPermissions: CheckPermissions,
  requestor: Requestor,
  applicationId: string,
  permission: Permission,
): Promise<void> {
  if (!applicationId) throw new Error("Colonne « ID Application » vide.");

  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    select: { id: true },
  });
  if (!application) {
    throw new Error(`Application introuvable (id=${applicationId}).`);
  }

  if (!(await checkPermissions.can([permission], requestor, applicationId))) {
    throw new Error(insufficientRightsMessage(permission, applicationId));
  }
}

/**
 * Valide un DTO d'import avec la politique commune des feuilles Excel :
 * propriétés inconnues ignorées (whitelist sans rejet strict), erreurs agrégées
 * en un message lisible consigné dans le rapport d'import (#2250).
 */
export async function validateImportDto(dto: object): Promise<void> {
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: false,
  });
  if (errors.length > 0) {
    const details = errors
      .map((e) => Object.values(e.constraints ?? {}).join(", "))
      .filter(Boolean)
      .join(" ; ");
    throw new Error(`Validation échouée : ${details}`);
  }
}

type SheetRows<K extends string> = {
  worksheet: ExcelJS.Worksheet;
  columns: Record<K, string>;
  sheetName: string;
  report: ImportReportDto;
  logger: Pick<Logger, "warn">;
  save: (
    row: number,
    data: Record<K, string>,
  ) => Promise<ImportReportEntryDto & { status: "created" | "updated" }>;
  identify: (data: Record<K, string>) => string | undefined;
} & (
  | { requiredHeaders: readonly string[] }
  | { headerIndex: Record<string, number> }
);

function importFailureMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Échec de l’enregistrement de la ligne.";
}

/** Parcourt les lignes non vides dans l’ordre du classeur. Une ligne en erreur n’interrompt pas la suite de l’import. */
export async function processSheetRows<K extends string>(
  options: SheetRows<K>,
): Promise<void> {
  const { worksheet, columns, sheetName, report, logger, save, identify } =
    options;
  // Les applications ont déjà vérifié leurs colonnes de listes historiques ou JSON.
  const headerIndex =
    "headerIndex" in options
      ? options.headerIndex
      : requiredHeaderIndex(
          worksheet,
          options.requiredHeaders,
          sheetName,
          report.logs,
          logger,
        );
  if (!headerIndex) return;
  report.summary.processedSheets.push(sheetName);
  const fields = Object.keys(columns) as K[];

  async function saveEntry(
    row: number,
    data: Record<K, string>,
  ): Promise<ImportReportEntryDto> {
    try {
      return await save(row, data);
    } catch (error) {
      const message = importFailureMessage(error);
      logger.warn(`Ligne ${row} (${sheetName}) en erreur : ${message}`);
      return {
        sheet: sheetName,
        row,
        status: "error",
        identifier: identify(data),
        message,
      };
    }
  }

  // Le générateur démarre une seule écriture à la fois. Une ligne peut
  // dépendre de l’écriture précédente, y compris après un rejet.
  async function* entries(index: Record<string, number>) {
    for (let row = 2; row <= worksheet.rowCount; row++) {
      const getCell = makeCellReader(index, worksheet.getRow(row));
      const data = Object.fromEntries(
        fields.map((field) => [field, getCell(columns[field])]),
      ) as Record<K, string>;
      if (Object.values(data).some((value) => value !== "")) {
        yield saveEntry(row, data);
      }
    }
  }

  for await (const entry of entries(headerIndex)) {
    report.entries.push(entry);
    report.summary[entry.status === "error" ? "errors" : entry.status]++;
  }
}
