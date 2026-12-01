import { Workbook, type CellValue } from "exceljs";
import { IsString, ValidateNested } from "class-validator";
import {
  buildHeaderIndex,
  cellToString,
  coerceDate,
  coerceNumber,
  coerceOuiNon,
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
