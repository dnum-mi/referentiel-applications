import type { PrismaService } from "../../prisma/prisma.service";
import type { LoggerService } from "../../logger/logger.service";
import { StatsService } from "./stats.service";
import { GetIqAvgGroupedUseCase } from "./use-cases/get-iq-avg-grouped.use-case";
import { StatsRepository } from "../infrastructure/stats.repository";
import { StatsCronService } from "../cron/stats.cron.service";
import { StatsHelper } from "../infrastructure/helpers/stats.helper";

function setup() {
  const stats = {
    findMany: jest.fn().mockResolvedValue([]),
    create: jest
      .fn()
      .mockImplementation(({ data }) => ({ id: "daily", ...data })),
  };
  const application = { findMany: jest.fn() };
  const repository = new StatsRepository({
    stats,
    application,
  } as unknown as PrismaService);
  const service = new StatsService(
    repository,
    new GetIqAvgGroupedUseCase(repository),
  );
  const logger = { log: jest.fn(), error: jest.fn() };
  return {
    stats,
    application,
    service,
    logger,
    cron: new StatsCronService(service, logger as unknown as LoggerService),
  };
}

describe("Statistiques de qualité", () => {
  afterEach(() => jest.useRealTimers());
  it("stocke la moyenne arrondie des IQ connus à minuit de Paris, une fois par jour", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-05-14T10:00:00Z"));
    const { stats, application, service } = setup();
    application.findMany.mockResolvedValue([
      { quality: null },
      { quality: 0 },
      { quality: 40 },
      { quality: 60 },
    ]);
    const expected = { date: new Date("2026-05-13T22:00:00Z"), valeur: 33.33 };
    await expect(service.computeAndStoreDailyIqAvg()).resolves.toEqual(
      expected,
    );
    stats.findMany.mockResolvedValue([expected]);
    await expect(service.computeAndStoreDailyIqAvg()).resolves.toEqual(
      expected,
    );
    expect(stats.create).toHaveBeenCalledTimes(1);
    expect(application.findMany).toHaveBeenCalledTimes(1);
    expect(stats.create).toHaveBeenCalledWith({
      data: { type: "iqAvg", ...expected },
    });
    expect(
      StatsHelper.getUtcMidnightForParis(new Date("2026-01-14T10:00:00Z")),
    ).toEqual(new Date("2026-01-13T23:00:00Z"));
  });
  it("journalise la réussite et les erreurs du calcul quotidien", async () => {
    const { application, stats, logger, cron } = setup();
    const error = new Error("base indisponible");
    application.findMany.mockResolvedValueOnce([]).mockRejectedValueOnce(error);
    await cron.handleDailyIqAvgJob();
    expect(stats.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ valeur: 0 }),
    });
    await cron.handleDailyIqAvgJob();
    expect(logger.error).toHaveBeenCalledWith(expect.any(String), error);
    expect(stats.create).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["day", [2, 1, 1, 1]],
    ["week", [3, 1, 1]],
    ["month", [4, 1]],
    ["year", [5]],
  ] as const)(
    "répartit les relevés dans les périodes demandées (%s)",
    async (period, counts) => {
      const { stats, service } = setup();
      const days = [
        "2026-06-10",
        "2026-06-10",
        "2026-06-11",
        "2026-06-23",
        "2026-07-07",
      ];
      const samples = days.map((day, index) => ({
        date: new Date(`${day}T10:00:00Z`),
        valeur: (index + 1) * 10,
      }));
      stats.findMany.mockResolvedValue(samples);
      const from = samples[0].date;
      const to = samples[samples.length - 1].date;
      const groups = await service.getIqAvgGrouped(from, to, period);
      expect(groups.map((group) => group.count)).toEqual(counts);
      expect(groups[0]).toMatchObject({
        min: 10,
        max: counts[0] * 10,
        moyenne: (10 + counts[0] * 10) / 2,
      });
      expect(stats.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { type: "iqAvg", date: { gte: from, lte: to } },
        }),
      );
    },
  );
});
