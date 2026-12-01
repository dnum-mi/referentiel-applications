import { Workbook } from "exceljs";
import { ExcelBuilderService } from "./excel-builder.service";
import { ensureSheetHasAtLeastOneRow } from "../utils/excel.utils";

it("conserve les lignes et fournit un substitut pour une feuille vide", () => {
  const rows = [{ value: "A" }];
  expect(ensureSheetHasAtLeastOneRow(rows, { value: "" })).toEqual(rows);
  expect(ensureSheetHasAtLeastOneRow([], { value: "" })).toEqual([
    { value: "" },
  ]);
});

it("écrit une liste dans une cellule de texte", async () => {
  const bytes = await new ExcelBuilderService().buildWorkbook([
    {
      name: "Contacts",
      columns: [{ header: "Noms", key: "names" }],
      rows: [{ names: ["Alice", "Bob"] }],
    },
  ]);
  const workbook = new Workbook();
  await workbook.xlsx.load(Uint8Array.from(bytes).buffer);
  expect(workbook.getWorksheet("Contacts").getCell("A2").value).toBe(
    "Alice,Bob",
  );
});

it("colore les lignes dont l'identifiant est absent ou représenté par une date", async () => {
  const bytes = await new ExcelBuilderService().buildWorkbook([
    {
      name: "Applications",
      columns: [
        { header: "id", key: "id" },
        { header: "Libellé", key: "label" },
      ],
      rows: [
        { id: null, label: "Sans identifiant" },
        { id: new Date("2026-01-01T00:00:00Z"), label: "Date" },
      ],
    },
  ]);
  const workbook = new Workbook();
  await workbook.xlsx.load(Uint8Array.from(bytes).buffer);
  const sheet = workbook.getWorksheet("Applications");
  expect(sheet.getCell("A2").value).toBeNull();
  expect(sheet.getCell("A3").value).toEqual(new Date("2026-01-01T00:00:00Z"));
  expect(sheet.getCell("B2").fill).not.toEqual(sheet.getCell("B3").fill);
});
