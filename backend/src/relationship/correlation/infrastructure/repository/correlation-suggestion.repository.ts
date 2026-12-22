import { MetadataTypes } from "src/utils/constants.util";
import { forEachInSeries } from "src/common/utils/for-each-in-series";
import { relationAddMetadata } from "../../../relation-add-metadata";
import { normalizeCorrelationPair } from "../../correlation-pair.util";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "src/prisma/prisma.service";
import {
  CorrelationSuggestionWithApplications,
  FindAllCorrelationSuggestionsOptions,
  ICorrelationSuggestionRepository,
} from "./correlation-suggestion.repository.interface";

const APPLICATION_INCLUDE = {
  sourceApplication: { select: { id: true, label: true } },
  targetApplication: { select: { id: true, label: true } },
} as const;

/** Champs de tri autorisés ; tout autre `sortBy` retombe sur le score. */
const SORTABLE_FIELDS = ["score", "createdAt", "status"] as const;

@Injectable()
export class CorrelationSuggestionRepository implements ICorrelationSuggestionRepository {
  constructor(private readonly prisma: PrismaService) {}

  public async findAllPaginated({
    status,
    page,
    pageSize,
    sortBy,
    order,
  }: FindAllCorrelationSuggestionsOptions): Promise<{
    results: CorrelationSuggestionWithApplications[];
    total: number;
  }> {
    const where: Prisma.CorrelationSuggestionWhereInput = status
      ? { status }
      : {};

    const sortField = SORTABLE_FIELDS.find((field) => field === sortBy)
      ? (sortBy as (typeof SORTABLE_FIELDS)[number])
      : "score";
    const orderBy = { [sortField]: order ?? "desc" };

    const effectivePageSize = pageSize ?? 15;
    // pageSize=0 : pagination désactivée (convention PaginationDto)
    const pagination =
      effectivePageSize > 0
        ? { skip: (page ?? 0) * effectivePageSize, take: effectivePageSize }
        : {};

    const [results, total] = await this.prisma.$transaction([
      this.prisma.correlationSuggestion.findMany({
        where,
        orderBy,
        include: APPLICATION_INCLUDE,
        ...pagination,
      }),
      this.prisma.correlationSuggestion.count({ where }),
    ]);

    return { results, total };
  }

  review(id: string, status: "ACCEPTED" | "REJECTED", reviewedById: string) {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.correlationSuggestion.updateMany({
        where: { id, status: "PENDING" },
        data: { status, reviewedById, reviewedAt: new Date() },
      });
      const suggestion = await tx.correlationSuggestion.findUnique({
        where: { id },
        include: APPLICATION_INCLUDE,
      });
      const notifications: { applicationId: string; description: string }[] =
        [];
      if (updated.count && suggestion && status === "ACCEPTED") {
        const pair = normalizeCorrelationPair(
          suggestion.applicationSourceId,
          suggestion.applicationTargetId,
        );
        const relation = await tx.relation.createMany({
          data: { ...pair, type: "is_correlated_with" },
          skipDuplicates: true,
        });
        if (relation.count) {
          const entries = relationAddMetadata(suggestion, reviewedById);
          await forEachInSeries(entries, async ({ applicationId, title }) => {
            const description = `${MetadataTypes.add.label} ${title}`;
            await tx.metadata.create({
              data: {
                applicationId,
                createdById: reviewedById,
                action: MetadataTypes.add.dbAction,
                description,
              },
            });
            notifications.push({ applicationId, description });
          });
        }
      }
      return { suggestion, applied: updated.count === 1, notifications };
    });
  }
}
