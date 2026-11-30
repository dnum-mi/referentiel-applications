import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { PrismaClient } from "@prisma/client";
import {
  createTestDatabase,
  dropTestDatabase,
} from "../tests/test-database.utils";
import {
  CORRELATION_QA_FIXTURES,
  correlationQaFixture,
} from "./qa-correlation-fixtures";
import prismaConfig from "../prisma.config";

// Le seed installe des comptes et des données globales. On lui réserve sa
// propre base pour préserver l'isolation des suites applicatives concurrentes.
describe("Prisma seeds", () => {
  jest.setTimeout(120_000);
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/test_seed_${randomUUID().replaceAll("-", "")}`;
  const prisma = new PrismaClient({ datasourceUrl: url.href });
  let databaseCreated = false;

  beforeAll(async () => {
    await createTestDatabase(url.href);
    databaseCreated = true;
    await promisify(execFile)(
      "./node_modules/.bin/prisma",
      ["migrate", "deploy"],
      {
        env: { ...process.env, DATABASE_URL: url.href },
      },
    );
  });

  beforeEach(() => {
    jest.replaceProperty(process, "env", {
      ...process.env,
      DATABASE_URL: url.href,
    });
    jest.spyOn(console, "log").mockImplementation();
    jest.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`exit ${code}`);
    });
  });
  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await prisma.$disconnect();
    if (databaseCreated) await dropTestDatabase(url.href);
  });

  async function seedDevelopment(
    args: string[] = [],
    prepare?: () => Promise<void>,
  ) {
    await jest.isolateModulesAsync(async () => {
      jest.replaceProperty(process, "argv", ["node", "seed.ts", ...args]);
      const { faker } = await import("@faker-js/faker");
      faker.seed(2026);
      const { getPrismaClient } = await import("../tests/fakers/prisma");
      try {
        await prepare?.();
        await (
          await import("./seed")
        ).seedCompletion;
      } finally {
        await getPrismaClient().$disconnect();
      }
    });
  }

  async function seedQa() {
    await jest.isolateModulesAsync(async () => {
      await (
        await import("./seed-qa")
      ).seedCompletion;
    });
  }

  it("seeds development accounts, applications, ownership, campaigns and statistics", async () => {
    expect(prismaConfig).toMatchObject({
      schema: "prisma/schema",
      migrations: {
        path: "prisma/migrations",
        seed: expect.stringContaining("prisma/seed.ts"),
      },
    });
    await seedDevelopment();
    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: "admin@example.com" },
    });
    expect(admin).toMatchObject({
      role: "ADMIN",
      additionalPermissions: ["BetaFeatures"],
    });
    expect(await prisma.application.count()).toBe(100);
    expect(
      await prisma.application.count({ where: { currentStatusId: null } }),
    ).toBe(0);
    expect(await prisma.hosting.count()).toBe(100);
    expect(await prisma.compliance.count()).toBe(100);
    const years = (
      await prisma.mditCampaign.findMany({ orderBy: { year: "asc" } })
    ).map(({ year }) => year);
    const year = new Date().getFullYear();
    expect(years).toEqual(expect.arrayContaining([year - 2, year - 1, year]));
    expect(await prisma.technicalDebtInfo.count()).toBe(300);
    expect(await prisma.actor.count({ where: { email: admin.email } })).toBe(2);
    expect(await prisma.dataDescription.count()).toBe(50);
    expect(await prisma.stats.count({ where: { type: "iqAvg" } })).toBe(6);
  });

  it("reports missing migration fixtures and exits with failure in development mode", async () => {
    const renamed = await prisma.actorType.updateMany({
      where: { code: "MOA" },
      data: { code: "TEST_MISSING_MOA" },
    });
    expect(renamed.count).toBe(1);
    const report = jest.spyOn(console, "error").mockImplementation();
    try {
      await expect(
        seedDevelopment(["--environment=development"]),
      ).rejects.toThrow("exit 1");
      expect(report).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining("MOA") }),
      );
    } finally {
      await prisma.actorType.updateMany({
        where: { code: "TEST_MISSING_MOA" },
        data: { code: "MOA" },
      });
    }
  });

  it("starts the stress profile by adding readers beyond the three demo accounts", async () => {
    const failure = new Error("stop at the first extra reader");
    const report = jest.spyOn(console, "error").mockImplementation();
    await expect(
      seedDevelopment(["--environment=stress"], async () => {
        const { UserFaker } = await import("../tests/fakers/user.faker");
        const createUser = UserFaker.create.bind(UserFaker);
        jest.spyOn(UserFaker, "create").mockImplementation((params) => {
          if (!params?.email && params?.role === "READER") throw failure;
          return createUser(params);
        });
      }),
    ).rejects.toThrow("exit 1");
    expect(report).toHaveBeenCalledWith(failure);
  });

  it("installs idempotent QA fixtures with disjoint browser pairs and stable review states", async () => {
    await seedQa();
    await seedQa();
    const pairs = CORRELATION_QA_FIXTURES.map(
      ({ suggestionId }) => suggestionId,
    );
    expect(new Set(pairs).size).toBe(9);
    const saved = await prisma.correlationSuggestion.findMany({
      where: { id: { in: pairs } },
    });
    expect(saved).toHaveLength(9);
    expect(saved.filter(({ status }) => status === "ACCEPTED")).toHaveLength(3);
    const accepted = correlationQaFixture("webkit", "accepted");
    expect(
      await prisma.relation.findUnique({ where: { id: accepted.relationId } }),
    ).toMatchObject({
      applicationSourceId: accepted.source.id,
      applicationTargetId: accepted.target.id,
      type: "is_correlated_with",
    });
    expect(() => correlationQaFixture("unknown", "accept")).toThrow(
      "unknown/accept",
    );
    expect(
      await prisma.technologyStack.count({
        where: { application: { label: "QA-EOL" } },
      }),
    ).toBe(5);
  });

  it("warns when the search index cannot be refreshed", async () => {
    // Simulate a schema without the materialized view, after successful inserts.
    await prisma.$executeRawUnsafe(
      "ALTER MATERIALIZED VIEW application_search_index RENAME TO seed_test_index",
    );
    const warning = jest.spyOn(console, "warn").mockImplementation();
    try {
      await seedQa();
      expect(warning).toHaveBeenCalledWith(
        expect.stringContaining("application_search_index"),
        expect.anything(),
      );
      expect(warning).toHaveBeenCalledTimes(1);
    } finally {
      await prisma.$executeRawUnsafe(
        "ALTER MATERIALIZED VIEW seed_test_index RENAME TO application_search_index",
      );
    }
  });

  it("reports a QA seed failure and exits with a nonzero status", async () => {
    jest.replaceProperty(process, "env", {
      ...process.env,
      DATABASE_URL: "invalid-url",
    });
    const report = jest.spyOn(console, "error").mockImplementation();
    await expect(seedQa()).rejects.toThrow("exit 1");
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("datasource"),
      }),
    );
  });
});
