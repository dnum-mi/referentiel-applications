import type { Requestor } from "src/user/entities/user.entity";
import { StatsController } from "./stats.controller";
import type { StatsService } from "../application/stats.service";
import { BadRequestException } from "@nestjs/common";

it.each([
  [undefined, undefined, undefined, undefined],
  ["", "", undefined, undefined],
  [" ", "2026-02-01", undefined, new Date("2026-02-01")],
  ["2026-01-01", "", new Date("2026-01-01"), undefined],
  ["2026-01-01", "2026-02-01", new Date("2026-01-01"), new Date("2026-02-01")],
])(
  "transmet les bornes facultatives %s / %s",
  async (from, to, expectedFrom, expectedTo) => {
    const getIqAvgGrouped = jest
      .fn()
      .mockResolvedValue([{ label: "janvier", count: 2 }]);
    const controller = new StatsController({
      getIqAvgGrouped,
    } as unknown as StatsService);
    const requestor = { id: "admin" } as Requestor;
    await expect(
      controller.getIqAvgGrouped(from, to, "month", requestor),
    ).resolves.toEqual([{ label: "janvier", count: 2 }]);
    expect(getIqAvgGrouped).toHaveBeenCalledWith(
      expectedFrom,
      expectedTo,
      "month",
      requestor,
    );
  },
);

it.each(["invalide", "2026-02-30", "12/03/2026"])(
  "rejette une date invalide %s avant d'appeler le service",
  async (date) => {
    const getIqAvgGrouped = jest.fn();
    const controller = new StatsController({
      getIqAvgGrouped,
    } as unknown as StatsService);
    await expect(controller.getIqAvgGrouped(date, undefined)).rejects.toThrow(
      BadRequestException,
    );
    await expect(controller.getIqAvgGrouped(undefined, date)).rejects.toThrow(
      BadRequestException,
    );
    expect(getIqAvgGrouped).not.toHaveBeenCalled();
  },
);
