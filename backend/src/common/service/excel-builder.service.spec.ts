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
