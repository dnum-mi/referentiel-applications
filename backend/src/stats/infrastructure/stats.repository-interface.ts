import type { Prisma, Stats, StatsType } from "@prisma/client";

export interface IStatsRepository {
  getStatsBetweenDates: (
    from: Date,
    to: Date,
    type: StatsType,
  ) => Promise<{ date: Date; valeur: number }[]>;
  getAverageApplicationQuality: (
    where?: Prisma.ApplicationWhereInput,
  ) => Promise<number | null>;
  createStat: (type: StatsType, date: Date, valeur: number) => Promise<Stats>;
}
