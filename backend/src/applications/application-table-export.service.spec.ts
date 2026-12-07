import type { Requestor } from "../user/entities/user.entity";
import { ApplicationTableExportService } from "./application-table-export.service";

it("traduit les critères multivalués et les relations dans la feuille de contexte", async () => {
  const buildWorkbook = jest.fn().mockResolvedValue(Buffer.from("classeur"));
  const exportService = new ApplicationTableExportService(
    { search: async () => ({ results: [] }) } as never,
    undefined,
    { buildWorkbook } as never,
  );
  await exportService.exportExcel(
    {
      technologyEolStatus: "eol-soon",
      priorityRestart: ["R0", "R1"],
      is_part_of: "INCLUDE",
      in_replacement_of: "EXCLUDE",
    },
    { columns: ["label"] },
    {} as Requestor,
  );
  const [sheets] = buildWorkbook.mock.calls[0];
  expect(sheets[1].rows.map((r: { value: unknown }) => r.value)).toEqual(
    expect.arrayContaining([
      "Fin de vie proche",
      "Inclure",
      "Exclure",
      "R0 - Immédiat (H24), R1 - Dès que le socle technique est rétabli (H24)",
    ]),
  );
});

it("conserve les critères faux et ignore un lien de catalogue externe", async () => {
  const buildWorkbook = jest.fn().mockResolvedValue(Buffer.from("xlsx"));
  const service = new ApplicationTableExportService(
    { search: async () => ({ results: [] }) } as never,
    undefined,
    { buildWorkbook } as never,
  );
  await service.exportExcel(
    {
      missingMoa: false,
      missingHosting: true,
      is_part_of: "NEUTRAL",
      isActor: false,
      label: "",
    },
    {
      columns: ["label"],
      cataloguePath: "https://external.test/recherche-application",
    },
    {} as Requestor,
    "https://refapp.test",
  );
  const rows = buildWorkbook.mock.calls[0][0][1].rows;
  expect(rows).toEqual(
    expect.arrayContaining([
      { criterion: "Sans MOA", value: "Non" },
      { criterion: "Applications dont je suis acteur", value: "Non" },
    ]),
  );
  expect(rows).not.toContainEqual(
    expect.objectContaining({ criterion: "Rouvrir la recherche" }),
  );
});
