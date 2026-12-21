import { createEmptyReport } from "../dto/import-report.dto";
import { Workbook, type CellValue } from "exceljs";
import { IsString, ValidateNested } from "class-validator";
import {
  buildHeaderIndex,
  cellToString,
  coerceDate,
  coerceNumber,
  coerceOuiNon,
  processSheetRows,
  validateImportDto,
} from "./excel.utils";

it.each<[CellValue, string]>([
  [
    { formula: "TODAY()", result: new Date("2026-01-01Z") },
    "2026-01-01T00:00:00.000Z",
  ],
  [{ formula: "A1", result: { error: "#REF!" } }, '{"error":"#REF!"}'],
  [{ formula: "2+2", result: 4 }, "4"],
  [{ formula: "A1" }, ""],
])("lit le résultat mémorisé de la formule %j", (cell, expected) => {
  expect(cellToString(cell)).toBe(expected);
});

it.each([
  ["   ", undefined],
  [" 2026-01-01 ", "2026-01-01T00:00:00.000Z"],
  ["inconnue", "inconnue"],
])("normalise la date %j", (cell, expected) => {
  expect(coerceDate(cell)).toBe(expected);
});

it("ignore un en-tête vide et les nombres ou booléens vides", () => {
  const sheet = new Workbook().addWorksheet("Feuille");
  sheet.addRow(["Libellé", "   ", "Code"]);
  expect(buildHeaderIndex(sheet)).toEqual({ Libellé: 1, Code: 3 });
  expect(coerceNumber("  ")).toBeUndefined();
  expect(coerceOuiNon(" ", "Actif")).toBeUndefined();
});
it("rapporte une erreur de validation imbriquée même sans contraintes sur le parent", async () => {
  class Child {
    @IsString() value: unknown = 42;
  }
  class Parent {
    @ValidateNested() child = new Child();
  }
  await expect(validateImportDto(new Parent())).rejects.toThrow(
    "Validation échouée",
  );
});

it("attend chaque écriture et continue après un rejet sans message lisible", async () => {
  const worksheet = new Workbook().addWorksheet("Feuille");
  worksheet.addRows([["Nom"], ["Premier"], [""], ["Dernier"]]);
  const report = createEmptyReport();
  const logger = { warn: jest.fn() };
  const save = jest
    .fn()
    .mockRejectedValueOnce({ code: 503 })
    .mockResolvedValueOnce({ sheet: "Feuille", row: 4, status: "created" });
  const result = processSheetRows({
    worksheet,
    columns: { name: "Nom" },
    sheetName: "Feuille",
    report,
    logger,
    save,
    identify: (data) => data.name,
    requiredHeaders: ["Nom"],
  });
  expect(save).toHaveBeenCalledTimes(1);
  await result;
  expect(save.mock.calls).toEqual([
    [2, { name: "Premier" }],
    [4, { name: "Dernier" }],
  ]);
  expect(report.entries).toEqual([
    {
      sheet: "Feuille",
      row: 2,
      status: "error",
      identifier: "Premier",
      message: "Échec de l’enregistrement de la ligne.",
    },
    { sheet: "Feuille", row: 4, status: "created" },
  ]);
  expect(report.summary).toMatchObject({ errors: 1, created: 1, updated: 0 });
  expect(logger.warn).toHaveBeenCalledTimes(1);
});
