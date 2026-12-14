import { Prisma } from "@prisma/client";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import type { PrismaService } from "./prisma/prisma.service";
import { HostingOptionService } from "./hosting-option/hosting-option.service";
import { CreateHostingOptionDto } from "./hosting-option/dto/hosting-option.dto";
import { CreateTagDto } from "./tag/dto/tag.dto";
import { LinksService } from "./links/links.service";
import { ActionLogService } from "./action-log/action-log.service";
import { MditCampaignService } from "./mdit-campaign/mdit-campaign.service";
import { OrganizationsService } from "./organizations/organizations.service";
import { PrismaQueryBuilder as OrganizationQuery } from "./organizations/prisma-query-builder.service";
import { StatusesService } from "./statuses/statuses.service";
import { SavedFilterService } from "./saved-filter/saved-filter.service";

it("liste les plateformes sans filtre ou avec un tri sans direction", async () => {
  const paginate = jest.fn().mockResolvedValue({ results: [], total: 0 });
  const service = new HostingOptionService({
    hostingOption: { paginate },
  } as unknown as PrismaService);
  await service.findAllHostingOptions();
  expect(paginate.mock.calls[0][0].where).toEqual({});
  await service.findAllHostingOptions({ sortBy: "site" });
  expect(paginate.mock.calls[1][0].orderBy[0]).toEqual({ site: "asc" });
});

it("laisse la validation refuser des noms numériques sans les convertir en texte", async () => {
  const option = plainToInstance(CreateHostingOptionDto, {
    site: 42,
    provider: "P",
    platform: "P",
  });
  expect(option).toMatchObject({ site: 42 });
  expect((await validate(option)).map((error) => error.property)).toContain(
    "site",
  );
  const tag = plainToInstance(CreateTagDto, { name: 42 });
  expect(tag).toMatchObject({ name: 42 });
  expect((await validate(tag)).map((error) => error.property)).toContain(
    "name",
  );
});

it.each([undefined, "desc"] as const)(
  "trie les liens avec une direction %s",
  async (order) => {
    const paginate = jest.fn().mockResolvedValue({ results: [], total: 0 });
    const service = new LinksService(
      { externalRessource: { paginate } } as unknown as PrismaService,
      undefined,
      undefined,
    );
    await service.find({ applicationId: "app", sortBy: "link", order });
    expect(paginate.mock.calls[0][0].orderBy).toEqual({ link: order ?? "asc" });
  },
);

it("filtre le journal avec seulement une date de début", async () => {
  const paginate = jest.fn().mockResolvedValue({ results: [], total: 0 });
  const service = new ActionLogService({
    actionLog: { paginate },
  } as unknown as PrismaService);
  await service.findAllPaginated({ createdAtGte: "2026-01-01" });
  expect(paginate.mock.calls[0][0].where).toEqual({
    createdAt: { gte: new Date("2026-01-01") },
  });
});

it("modifie le millésime d'une campagne quand celui-ci est libre", async () => {
  const row = { id: "c", year: 2026 };
  const update = jest.fn().mockResolvedValue({ ...row, year: 2027 });
  const service = new MditCampaignService({
    mditCampaign: {
      findUnique: jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(row),
      update,
    },
  } as unknown as PrismaService);
  await expect(
    service.updateCampaign("c", { year: 2027 }),
  ).resolves.toMatchObject({ year: 2027 });
  expect(update).toHaveBeenCalledWith({
    where: { id: "c" },
    data: { year: 2027 },
    include: undefined,
  });
});

it("supprime une organisation forcée sans ignorer le contrôle des utilisateurs", async () => {
  const findFirst = jest.fn().mockResolvedValue(null);
  const findMany = jest.fn();
  const remove = jest.fn();
  const service = new OrganizationsService(
    {
      user: { findFirst },
      organization: { findMany, delete: remove },
    } as unknown as PrismaService,
    new OrganizationQuery(),
  );
  await service.deleteSafe("org", true);
  expect(findFirst).toHaveBeenCalledWith({
    where: { scopeOrganizationId: "org" },
    select: { id: true },
  });
  expect(findMany).not.toHaveBeenCalled();
  expect(remove).toHaveBeenCalledWith({ where: { id: "org" } });
});

it("ne pointe pas vers un statut inexistant si la fiche n'en possède aucun", async () => {
  const update = jest.fn();
  const service = new StatusesService({
    applicationStatus: {},
    application: {},
  } as unknown as PrismaService);
  await service.updateCurrentStatus("app", {
    applicationStatus: { findFirst: async () => null },
    application: { update },
  });
  expect(update).not.toHaveBeenCalled();
});

it("préserve une erreur Prisma autre qu'un conflit ou une absence de filtre", async () => {
  const error = new Prisma.PrismaClientKnownRequestError("offline", {
    code: "P2010",
    clientVersion: "6.19.3",
  });
  const service = new SavedFilterService({
    savedFilter: { update: jest.fn().mockRejectedValue(error) },
  } as unknown as PrismaService);
  await expect(service.rename("u", "f", "Nouveau")).rejects.toBe(error);
});
