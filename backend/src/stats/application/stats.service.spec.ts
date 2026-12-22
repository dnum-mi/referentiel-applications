import type { Requestor } from "src/user/entities/user.entity";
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
  const application = { aggregate: jest.fn() };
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
    application.aggregate.mockResolvedValue({ _avg: { quality: 100 / 3 } });
    const expected = { date: new Date("2026-05-13T22:00:00Z"), valeur: 33.33 };
    await expect(service.computeAndStoreDailyIqAvg()).resolves.toEqual(
      expected,
    );
    stats.findMany.mockResolvedValue([expected]);
    await expect(service.computeAndStoreDailyIqAvg()).resolves.toEqual(
      expected,
    );
    expect(stats.create).toHaveBeenCalledTimes(1);
    expect(application.aggregate).toHaveBeenCalledTimes(1);
    expect(application.aggregate).toHaveBeenCalledWith({
      where: undefined,
      _avg: { quality: true },
    });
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
    application.aggregate
      .mockResolvedValueOnce({ _avg: { quality: null } })
      .mockRejectedValueOnce(error);
    await cron.handleDailyIqAvgJob();
    expect(stats.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ valeur: 0 }),
    });
    await cron.handleDailyIqAvgJob();
    expect(logger.error).toHaveBeenCalledWith(expect.any(String), error);
    expect(stats.create).toHaveBeenCalledTimes(1);
  });
  describe("administrateur de périmètre", () => {
    const admin = {
      role: "ADMIN",
      scopeOrganizationId: "scope",
      scopeOrganization: { id: "scope", path: "MI/DTNUM" },
    } as Requestor;

    beforeEach(() => {
      // Déjà le lundi 1er juin à Paris.
      jest.useFakeTimers().setSystemTime(new Date("2026-05-31T22:15:00Z"));
    });

    it.each([
      ["day", "2026-06-01"],
      ["week", "2026-06-01"],
      ["month", "2026-06"],
      ["year", "2026"],
    ] as const)(
      "groupe uniquement le relevé courant du périmètre (%s)",
      async (period, label) => {
        const { stats, application, service } = setup();
        application.aggregate.mockResolvedValue({ _avg: { quality: 0 } });
        const day = new Date("2026-06-01");
        await expect(
          service.getIqAvgGrouped(day, day, period, admin),
        ).resolves.toEqual([{ label, moyenne: 0, min: 0, max: 0, count: 1 }]);
        expect(application.aggregate).toHaveBeenCalledWith({
          where: {
            OR: [
              expect.objectContaining({ actors: expect.anything() }),
              expect.objectContaining({ businessDivisions: expect.anything() }),
            ],
          },
          _avg: { quality: true },
        });
        expect(stats.findMany).not.toHaveBeenCalled();
        expect(stats.create).not.toHaveBeenCalled();
      },
    );

    it.each(["2026-05-31", "2026-06-02"])(
      "ne fabrique aucun historique pour le %s",
      async (day) => {
        const { stats, application, service } = setup();
        await expect(
          service.getIqAvgGrouped(new Date(day), new Date(day), "day", admin),
        ).resolves.toEqual([]);
        expect(stats.findMany).not.toHaveBeenCalled();
        expect(application.aggregate).not.toHaveBeenCalled();
      },
    );

    it("ne confond pas absence d’IQ et IQ nul", async () => {
      const { stats, application, service } = setup();
      application.aggregate.mockResolvedValue({ _avg: { quality: null } });
      await expect(
        service.getIqAvgGrouped(undefined, undefined, "day", admin),
      ).resolves.toEqual([]);
      expect(stats.findMany).not.toHaveBeenCalled();
    });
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
