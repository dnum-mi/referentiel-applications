import { Injectable } from "@nestjs/common";
import { type Prisma, StatsType } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { IStatsRepository } from "./stats.repository-interface";

@Injectable()
export class StatsRepository implements IStatsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Récupère les stats entre deux dates pour un type donné */
  async getStatsBetweenDates(
    from: Date,
    to: Date,
    type: StatsType,
  ): Promise<{ date: Date; valeur: number }[]> {
    return this.prisma.stats.findMany({
      where: {
        type,
        date: { gte: from, lte: to },
      },
      orderBy: { date: "asc" },
      select: { date: true, valeur: true },
    });
  }

  async getAverageApplicationQuality(
    where?: Prisma.ApplicationWhereInput,
  ): Promise<number | null> {
    const { _avg } = await this.prisma.application.aggregate({
      where,
      _avg: { quality: true },
    });
    return _avg.quality === null ? null : Number(_avg.quality.toFixed(2));
  }

  /** Insère une stat */
  async createStat(type: StatsType, date: Date, valeur: number) {
    return this.prisma.stats.create({
      data: { type, date, valeur },
    });
  }
}
