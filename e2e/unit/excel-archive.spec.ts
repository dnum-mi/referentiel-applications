import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { Readable } from "node:stream";
import { buildSheetWorkbook } from "../support/import-xlsx";

test("l'expansion des archives respecte les exclusions dans un dossier avec accolades", async () => {
  const cwd = test.info().outputPath("data{qa}");
  await mkdir(join(cwd, "private"), { recursive: true });
  await writeFile(join(cwd, "public.txt"), "public");
  await writeFile(join(cwd, "private", "secret.txt"), "secret");

  const require = createRequire(import.meta.url);
  const requireFromExcel = createRequire(require.resolve("exceljs"));
  const requireFromArchiver = createRequire(
    requireFromExcel.resolve("archiver"),
  );
  const { file } = requireFromArchiver("archiver-utils");
  expect(
    file.expand({ cwd, nodir: true, ignore: join(cwd, "private", "**") }, [
      "**/*",
    ]),
  ).toEqual(["public.txt"]);
});

test("conserve les cellules du classeur utilisé par les imports QA", async () => {
  const buffer = await buildSheetWorkbook(
    "Applications",
    ["Libellé", "Nombre"],
    [["Référentiel", 0]],
  );
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Uint8Array.from(buffer).buffer);

  const sheet = workbook.getWorksheet("Applications")!;
  expect(sheet.getCell("A1").value).toBe("Libellé");
  expect(sheet.getCell("A2").value).toBe("Référentiel");
  expect(sheet.getCell("B2").value).toBe(0);
});

test("écrit une archive Excel en streaming lisible avec ses cellules et ses styles", async () => {
  // Le writer utilise Archiver, contrairement à Workbook.xlsx.writeBuffer.
  const filename = test.info().outputPath("archive.xlsx");
  const writer = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename,
    useSharedStrings: true,
    useStyles: true,
  });
  const date = new Date("2026-01-02T00:00:00Z");
  const applications = writer.addWorksheet("Applications");
  applications.addRow(["Libellé", "Nombre", "Date"]).commit();
  applications.addRow(["Référentiel", 0, date]).commit();
  writer.addWorksheet("Acteurs").addRow(["Équipe", "MOA"]).commit();
  await writer.commit();

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filename);
  expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
    "Applications",
    "Acteurs",
  ]);
  const sheet = workbook.getWorksheet("Applications")!;
  expect(sheet.getCell("A2").value).toBe("Référentiel");
  expect(sheet.getCell("B2").value).toBe(0);
  expect(sheet.getCell("C2").value).toEqual(date);
  expect(workbook.getWorksheet("Acteurs")!.getCell("A1").value).toBe("Équipe");
});

test("décompresse les classeurs QA avec Unzipper", async () => {
  const buffer = await buildSheetWorkbook(
    "Applications",
    ["Libellé", "Nombre"],
    [["Référentiel", 0]],
  );
  const require = createRequire(import.meta.url);
  const requireFromExcel = createRequire(require.resolve("exceljs"));
  const unzipper = requireFromExcel("unzipper");
  const archive = Readable.from(buffer).pipe(
    unzipper.Parse({ forceStream: true }),
  );
  const entries: Record<string, string> = {};
  for await (const entry of archive) {
    entries[entry.path] = (await entry.buffer()).toString("utf8");
  }
  expect(entries["xl/workbook.xml"]).toContain('name="Applications"');
  expect(entries["xl/sharedStrings.xml"]).toContain("Référentiel");
  expect(entries["xl/worksheets/sheet1.xml"]).toContain("<v>0</v>");
});
