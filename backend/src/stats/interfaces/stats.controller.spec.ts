import { StatsController } from "./stats.controller";
import type { StatsService } from "../application/stats.service";

it.each([
  [undefined, undefined],
  ["2026-01-01", "2026-02-01"],
])("transmet les bornes facultatives %s / %s", async (from, to) => {
  const getIqAvgGrouped = jest
    .fn()
    .mockResolvedValue([{ label: "janvier", count: 2 }]);
  const controller = new StatsController({
    getIqAvgGrouped,
  } as unknown as StatsService);
  await expect(controller.getIqAvgGrouped(from, to, "month")).resolves.toEqual([
    { label: "janvier", count: 2 },
  ]);
  expect(getIqAvgGrouped).toHaveBeenCalledWith(
    from && new Date(from),
    to && new Date(to),
    "month",
  );
});
