import type { CellValue } from "exceljs";
import { cellToString, coerceDate } from "./excel.utils";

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
