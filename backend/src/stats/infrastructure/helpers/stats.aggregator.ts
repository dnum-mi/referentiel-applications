import type {
  GroupBy,
  GroupedStat,
  StatEntry,
} from "src/stats/interfaces/types/stats-entry.type";
import { StatsHelper } from "./stats.helper";

/**
 * Agrégateur qui utilise uniquement le helper fourni pour le fuseau Europe/Paris et formate en ISO-like
 */
export class StatsAggregator {
  /**
   * Regroupe les entrées selon period et calcule moyenne, min, max, count
   */
  static groupByPeriod(data: StatEntry[], groupBy: GroupBy): GroupedStat[] {
    const grouped = new Map<string, number[]>();

    for (const entry of data) {
      // Normaliser la date au minuit Paris
      const dateAtParisMidnight = StatsHelper.getUtcMidnightForParis(
        entry.date,
      );
      const label = StatsAggregator.periodLabel(dateAtParisMidnight, groupBy);

      const bucket = grouped.get(label) ?? [];
      bucket.push(entry.valeur);
      grouped.set(label, bucket);
    }

    return Array.from(grouped.entries()).map(([label, valeurs]) => {
      const sum = valeurs.reduce((a, b) => a + b, 0);
      return {
        label,
        moyenne: Number((sum / valeurs.length).toFixed(2)),
        min: Math.min(...valeurs),
        max: Math.max(...valeurs),
        count: valeurs.length,
      };
    });
  }

  static periodLabel(day: Date, groupBy: GroupBy): string {
    switch (groupBy) {
      case "day":
        return day.toISOString().slice(0, 10);
      case "week": {
        const monday = new Date(day);
        monday.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
        return monday.toISOString().slice(0, 10);
      }
      case "month":
        return day.toISOString().slice(0, 7);
      case "year":
        return String(day.getUTCFullYear());
    }
  }
}
