import { ConflictException, NotFoundException } from "@nestjs/common";
import type { MetadatasService } from "src/metadatas/metadatas.service";
import { CorrelationSuggestionService } from "./correlation-suggestion.service";
import { CorrelationDetectionService } from "./correlation-detection.service";
import { ICorrelationSuggestionRepository } from "./infrastructure/repository/correlation-suggestion.repository.interface";

const suggestionRow = (overrides: Record<string, unknown> = {}) => ({
  id: "sug-1",
  applicationSourceId: "app-a",
  applicationTargetId: "app-b",
  sourceApplication: { id: "app-a", label: "Appli A" },
  targetApplication: { id: "app-b", label: "Appli B" },
  score: 0.75,
  signals: { nameSimilarity: 0.9, sharedDataCount: 2, sharedActorCount: 0 },
  status: "PENDING",
  createdAt: new Date("2026-08-20T00:00:00Z"),
  reviewedById: null,
  reviewedAt: null,
  ...overrides,
});

interface MakeServiceOptions {
  rows?: unknown[];
  total?: number;
  suggestion?: unknown;
  detectionResult?: unknown;
}

const makeService = ({
  rows = [],
  total,
  suggestion = null,
  detectionResult = { candidateCount: 0, createdCount: 0, updatedCount: 0 },
}: MakeServiceOptions = {}) => {
  const repository = {
    findAllPaginated: jest
      .fn()
      .mockResolvedValue({ results: rows, total: total ?? rows.length }),
    review: jest
      .fn()
      .mockResolvedValue({ suggestion, applied: false, notifications: [] }),
  };
  const metadatas = { notifyFollowedApplicationSubscribers: jest.fn() };
  const detectionService = {
    runDetectionSafely: jest.fn().mockResolvedValue(detectionResult),
  };
  const service = new CorrelationSuggestionService(
    repository as unknown as ICorrelationSuggestionRepository,
    metadatas as unknown as MetadatasService,
    detectionService as unknown as CorrelationDetectionService,
  );
  return { service, repository, metadatas, detectionService };
};

describe("CorrelationSuggestionService (#2285)", () => {
  describe("find", () => {
    it("renvoie la liste paginée avec le total et les signaux détaillés", async () => {
      const { service } = makeService({ rows: [suggestionRow()], total: 42 });

      const page = await service.find({ page: 0, pageSize: 15 });

      expect(page.total).toBe(42);
      expect(page.results).toHaveLength(1);
      expect(page.results[0]).toMatchObject({
        id: "sug-1",
        sourceApplication: { id: "app-a", label: "Appli A" },
        targetApplication: { id: "app-b", label: "Appli B" },
        score: 0.75,
        status: "PENDING",
        signals: {
          nameSimilarity: 0.9,
          sharedDataCount: 2,
          sharedActorCount: 0,
        },
      });
    });

    it("transmet le filtre de statut et les paramètres de pagination au repository", async () => {
      const { service, repository } = makeService();

      await service.find({
        status: "REJECTED",
        page: 2,
        pageSize: 10,
        sortBy: "createdAt",
        order: "asc",
      });

      expect(repository.findAllPaginated).toHaveBeenCalledWith({
        status: "REJECTED",
        page: 2,
        pageSize: 10,
        sortBy: "createdAt",
        order: "asc",
      });
    });
  });

  it.each(["accept", "reject"] as const)(
    "%s distingue une suggestion inconnue d’une suggestion revue",
    async (method) => {
      await expect(
        makeService().service[method]("missing", "user"),
      ).rejects.toThrow(NotFoundException);
      await expect(
        makeService({
          suggestion: suggestionRow({ status: "REJECTED" }),
        }).service[method]("sug-1", "user"),
      ).rejects.toThrow(ConflictException);
    },
  );

  describe("runDetection", () => {
    it("renvoie le résumé de la détection", async () => {
      const { service } = makeService({
        detectionResult: {
          candidateCount: 5,
          createdCount: 2,
          updatedCount: 1,
        },
      });

      await expect(service.runDetection()).resolves.toEqual({
        candidateCount: 5,
        createdCount: 2,
        updatedCount: 1,
      });
    });

    it("renvoie 409 quand une détection est déjà en cours", async () => {
      const { service } = makeService({ detectionResult: null });

      await expect(service.runDetection()).rejects.toThrow(ConflictException);
    });
  });
});
