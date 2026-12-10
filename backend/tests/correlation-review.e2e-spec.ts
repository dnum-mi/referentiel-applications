import { randomUUID } from "node:crypto";
import type { MetadatasService } from "src/metadatas/metadatas.service";
import type { PrismaService } from "src/prisma/prisma.service";
import type { CorrelationDetectionService } from "src/relationship/correlation/correlation-detection.service";
import { CorrelationSuggestionService } from "src/relationship/correlation/correlation-suggestion.service";
import { CorrelationSuggestionRepository } from "src/relationship/correlation/infrastructure/repository/correlation-suggestion.repository";
import { getPrismaClient } from "./fakers/prisma";

function barrier() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, wait };
}

describe("Revue atomique des corrélations (#2936)", () => {
  const prisma = getPrismaClient();
  const notify = jest.fn();
  const apps = [randomUUID(), randomUUID()].sort();
  const reviewers = [randomUUID(), randomUUID()];
  const pair = { applicationSourceId: apps[0], applicationTargetId: apps[1] };
  let id: string;
  const relationWhere = { ...pair, type: "is_correlated_with" as const };
  const historyWhere = { applicationId: { in: apps } };

  function service(client: unknown = prisma) {
    return new CorrelationSuggestionService(
      new CorrelationSuggestionRepository(client as PrismaService),
      {
        notifyFollowedApplicationSubscribers: notify,
      } as unknown as MetadatasService,
      {} as CorrelationDetectionService,
    );
  }

  beforeAll(async () => {
    await prisma.application.createMany({
      data: apps.map((id) => ({ id, label: id, description: "Test #2936" })),
    });
    await prisma.user.createMany({
      data: reviewers.map((id) => ({ id, email: `${id}@example.test` })),
    });
  });
  beforeEach(async () => {
    notify.mockClear();
    ({ id } = await prisma.correlationSuggestion.create({
      data: { ...pair, score: 1, signals: {} },
    }));
  });
  afterEach(async () => {
    await prisma.correlationSuggestion.deleteMany({ where: pair });
    await prisma.relation.deleteMany({ where: relationWhere });
    await prisma.metadata.deleteMany({ where: historyWhere });
  });
  afterAll(async () => {
    await prisma.application.deleteMany({ where: { id: { in: apps } } });
    await prisma.user.deleteMany({ where: { id: { in: reviewers } } });
    await prisma.$disconnect();
  });

  it.each([
    ["accept", "reject"],
    ["reject", "accept"],
    ["accept", "accept"],
  ] as const)("%s puis %s en concurrence", async (first, second) => {
    const claimed = barrier();
    const competing = barrier();
    const client = prisma.$extends({
      query: {
        correlationSuggestion: {
          async updateMany({ args, query }) {
            if (args.data.reviewedById === reviewers[1]) {
              competing.open();
              return query(args);
            }
            const result = await query(args);
            claimed.open();
            await competing.wait;
            return result;
          },
        },
      },
    });
    const reviews = service(client);
    const winner = reviews[first](id, reviewers[0]);
    await claimed.wait;
    const loser = reviews[second](id, reviewers[1]);
    const accepted = first === "accept";
    const status = accepted ? "ACCEPTED" : "REJECTED";
    await Promise.all([
      expect(winner).resolves.toMatchObject({
        status,
        reviewedById: reviewers[0],
      }),
      expect(loser).rejects.toMatchObject({
        status: 409,
        response: { code: "CORRELATION_ALREADY_REVIEWED", params: { status } },
      }),
    ]);
    expect(
      await prisma.correlationSuggestion.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({
      status,
      reviewedById: reviewers[0],
      reviewedAt: expect.any(Date),
    });
    expect(await prisma.relation.count({ where: relationWhere })).toBe(
      accepted ? 1 : 0,
    );
    const history = await prisma.metadata.findMany({
      where: historyWhere,
      orderBy: { applicationId: "asc" },
    });
    expect(history.map((row) => [row.applicationId, row.createdById])).toEqual(
      accepted ? apps.map((app) => [app, reviewers[0]]) : [],
    );
    expect(notify).toHaveBeenCalledTimes(history.length);
  });

  it("annule les écritures si la seconde trace échoue et permet la reprise", async () => {
    const failing = prisma.$extends({
      query: {
        metadata: {
          create({ args, query }) {
            if (args.data.applicationId === apps[1])
              throw new Error("Échec de la seconde trace");
            return query(args);
          },
        },
      },
    });
    await expect(service(failing).accept(id, reviewers[0])).rejects.toThrow(
      "Échec de la seconde trace",
    );
    expect(
      await prisma.correlationSuggestion.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({
      status: "PENDING",
      reviewedById: null,
      reviewedAt: null,
    });
    expect(await prisma.relation.count({ where: relationWhere })).toBe(0);
    expect(await prisma.metadata.count({ where: historyWhere })).toBe(0);
    expect(notify).not.toHaveBeenCalled();
    await expect(service().accept(id, reviewers[1])).resolves.toMatchObject({
      status: "ACCEPTED",
      reviewedById: reviewers[1],
    });
  });

  it("accepte une relation préexistante sans répéter sa traçabilité", async () => {
    await prisma.relation.create({ data: relationWhere });
    await expect(service().accept(id, reviewers[0])).resolves.toMatchObject({
      status: "ACCEPTED",
    });
    expect(await prisma.relation.count({ where: relationWhere })).toBe(1);
    expect(await prisma.metadata.count({ where: historyWhere })).toBe(0);
    expect(notify).not.toHaveBeenCalled();
  });
});
