import { Logger } from "@nestjs/common";
import { Requestor } from "../user/entities/user.entity";
import { ApplicationController } from "./application.controller";
import { ApplicationService } from "./application.service";
import { ApplicationRepository } from "./infrastructure/repository/application.repository";
import { PrismaQueryBuilder } from "./prisma-query-builder.service";

const user = {
  id: "u",
  email: "u@example.org",
  organization: { businessDivisionId: "division" },
} as Requestor;
function setup() {
  const application = {
    findMany: jest.fn(),
    update: jest.fn(),
    groupBy: jest.fn(),
    findUnique: jest.fn().mockResolvedValue({ description: "Description" }),
  };
  const prisma = {
    application,
    actor: { findMany: jest.fn().mockResolvedValue([]) },
    hosting: { findFirst: jest.fn() },
    compliance: { findFirst: jest.fn() },
    businessDivision: { findFirst: jest.fn() },
    externalRessource: { findMany: jest.fn().mockResolvedValue([]) },
    rgaaCompliance: { findMany: jest.fn().mockResolvedValue([]) },
    qualityCampaignTarget: {
      findMany: jest.fn().mockResolvedValue([{ campaignId: "c" }]),
    },
    qualityCampaignActionLog: { createMany: jest.fn(), findMany: jest.fn() },
  };
  const repo = new ApplicationRepository(prisma as never);
  const can = jest.fn();
  const tags = { findByNames: jest.fn().mockResolvedValue([{ id: "tag" }]) };
  const contact = {
    resolveByOrganizationPaths: jest
      .fn()
      .mockResolvedValue({ email: "admin@example.org" }),
  };
  const service = new ApplicationService(
    prisma as never,
    repo,
    tags as never,
    undefined,
    undefined,
    new PrismaQueryBuilder(prisma as never, undefined),
    { can, effectivePermissions: async () => new Set(["AppWrite"]) } as never,
    undefined,
    undefined,
    contact as never,
  );
  return {
    repo,
    application,
    prisma,
    can,
    service,
    contact,
    controller: new ApplicationController(
      service,
      undefined,
      undefined,
      undefined,
      undefined,
    ),
  };
}
describe("Pilotage des applications", () => {
  afterEach(() => jest.restoreAllMocks());
  it("calcule les cumuls mensuels et classe les effectifs par IQ décroissant", async () => {
    const { application, controller } = setup();
    application.findMany.mockResolvedValue([
      { metadatas: [] },
      { metadatas: [{ createdAt: new Date(2000, 0, 1) }] },
      { metadatas: [{ createdAt: new Date(2099, 0, 1) }] },
    ]);
    const months = await controller.countByMonth();
    expect(months).toHaveLength(6);
    expect(months.every((m) => m.total === 1)).toBe(true);
    expect(new Set(months.map((m) => m.month)).size).toBe(months.length);
    application.groupBy.mockResolvedValue([
      { quality: 20, _count: { _all: 4 } },
      { quality: 55, _count: { _all: 1 } },
    ]);
    await expect(controller.countByIq()).resolves.toEqual([
      { iq: 55, total: 1 },
      { iq: 20, total: 4 },
    ]);
  });
  it("rafraîchit chaque IQ en tâche de fond et journalise les échecs", async () => {
    const { application, service, controller } = setup();
    const error = new Error("lecture impossible");
    const log = jest.spyOn(Logger, "error").mockImplementation(() => {});
    const update = jest
      .spyOn(service, "updateApplicationQuality")
      .mockResolvedValue(undefined);
    application.findMany
      .mockResolvedValueOnce([{ id: "a" }, { id: "b" }])
      .mockRejectedValueOnce(error);
    await expect(
      controller.updateAllApplicationsQuality(),
    ).resolves.toMatchObject({ message: expect.stringContaining("en cours") });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(update.mock.calls).toEqual([["a"], ["b"]]);
    await controller.updateAllApplicationsQuality();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(log).toHaveBeenCalledWith(expect.any(String), error);
  });
  it("retrouve les contacts et consigne les actions qualité des campagnes actives", async () => {
    const { prisma, controller, contact, service } = setup();
    prisma.actor.findMany.mockResolvedValue([
      { actorType: { code: "MOA" }, organization: { path: "/A" } },
    ]);
    await expect(controller.getContactAdmin("a")).resolves.toMatchObject({
      email: "admin@example.org",
    });
    expect(contact.resolveByOrganizationPaths).toHaveBeenCalledWith(["/A"]);
    await expect(controller.getQualitySummary("a")).resolves.toMatchObject({
      hasDescription: true,
      hasHosting: false,
      actors: { MOA: true },
    });
    await service.recordQualityCampaignActions("a", user.id);
    expect(prisma.qualityCampaignActionLog.createMany).toHaveBeenCalledWith({
      skipDuplicates: true,
      data: ["description", "moa"].map((actionKey) => ({
        actionKey,
        applicationId: "a",
        completedById: user.id,
        campaignId: "c",
      })),
    });
    const error = new Error("indisponible");
    prisma.qualityCampaignTarget.findMany.mockRejectedValue(error);
    const log = jest.spyOn(Logger, "error").mockImplementation(() => {});
    await service.recordQualityCampaignActions("a");
    expect(log).toHaveBeenCalledWith(expect.any(String), error);
    const completedAt = new Date();
    prisma.qualityCampaignActionLog.findMany.mockResolvedValue([
      {
        campaignId: "c",
        campaign: { name: "Campagne" },
        actionKey: "description",
        completedAt,
        completedBy: { email: user.email },
      },
    ]);
    await expect(controller.getQualityCampaignActions("a")).resolves.toEqual([
      {
        campaignId: "c",
        campaignName: "Campagne",
        actionKey: "description",
        actionLabel: "Description renseignée",
        completedAt,
        completedByEmail: user.email,
      },
    ]);
  });
  it("restreint les points de dette au périmètre du lecteur et aux années choisies", async () => {
    const { can, repo, service } = setup();
    const find = jest
      .spyOn(repo, "findTechnicalDebtPoints")
      .mockResolvedValue([]);
    can.mockResolvedValueOnce(false).mockResolvedValueOnce(false);
    await expect(
      service.getTechnicalDebtPoints({ millesime: 2026 }, user),
    ).resolves.toEqual([]);
    expect(find).not.toHaveBeenCalled();
    can.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await service.getTechnicalDebtPoints({ millesime: 2026 }, user);
    const [where, orderBy, year] = find.mock.calls[0];
    expect(where.AND).toContainEqual({
      OR: [
        {
          actors: {
            some: { email: { equals: user.email, mode: "insensitive" } },
          },
        },
        { businessDivisions: { some: { id: "division" } } },
      ],
    });
    expect(orderBy).toEqual({ shortName: { sort: "asc", nulls: "last" } });
    expect(year).toBe(2026);
  });
  it("conserve les valeurs de listes et propage une panne d'écriture", async () => {
    const { application, service } = setup();
    const error = new Error("base indisponible");
    application.update.mockRejectedValue(error);
    await expect(
      service.update({
        applicationId: "a",
        requestor: user,
        data: {
          tags: ["tag"],
          targetPopulations: ["population"],
          purposes: [],
        },
      }),
    ).rejects.toBe(error);
    expect(application.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          tags: { set: [{ id: "tag" }] },
          targetPopulations: { set: ["population"] },
          purposes: { set: [] },
        },
      }),
    );
  });
});
