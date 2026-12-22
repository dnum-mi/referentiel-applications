import { Inject, Injectable } from "@nestjs/common";
import { type Prisma, StatsType } from "@prisma/client";
import { StatsHelper } from "src/stats/infrastructure/helpers/stats.helper";
import { StatsAggregator } from "src/stats/infrastructure/helpers/stats.aggregator";
import { IStatsRepository } from "src/stats/infrastructure/stats.repository-interface";
import { GroupBy } from "../../interfaces/types/stats-entry.type";

@Injectable()
export class GetIqAvgGroupedUseCase {
  constructor(
    @Inject("IStatsRepository")
    private readonly statsRepository: IStatsRepository,
  ) {}

  async execute(from: Date, to: Date, groupBy: GroupBy) {
    const rawStats = await this.statsRepository.getStatsBetweenDates(
      from,
      to,
      StatsType.iqAvg,
    );
    const entries = rawStats.map((s) => ({ date: s.date, valeur: s.valeur }));
    return StatsAggregator.groupByPeriod(entries, groupBy);
  }

  async executeForScope(
    scope: Prisma.ApplicationWhereInput,
    today: Date,
    from: Date,
    to: Date,
    groupBy: GroupBy,
  ) {
    // Les relevés historiques sont globaux, sans détail par application.
    // Ne jamais les exposer ni extrapoler la valeur courante aux jours passés.
    const calendar = new Intl.DateTimeFormat("en-CA", {
      timeZone: StatsHelper.TIMEZONE,
    });
    const day = calendar.format(today);
    if (day < calendar.format(from) || day > calendar.format(to)) return [];

    const moyenne =
      await this.statsRepository.getAverageApplicationQuality(scope);
    if (moyenne === null) return [];

    const label = StatsAggregator.periodLabel(new Date(day), groupBy);
    return [{ label, moyenne, min: moyenne, max: moyenne, count: 1 }];
  }
}
