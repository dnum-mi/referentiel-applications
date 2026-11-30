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
      "Inclure",
      "Exclure",
      "R0 - Immédiat (H24), R1 - Dès que le socle technique est rétabli (H24)",
    ]),
  );
});
