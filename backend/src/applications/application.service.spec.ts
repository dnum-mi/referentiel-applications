// Neutralise une dépendance circulaire préexistante du graphe d'import
// (base.service <-> metadatas.service) qui casse à l'évaluation sous ts-jest.
// Sans incidence ici : toutes les dépendances de ApplicationService sont mockées.
jest.mock("src/metadatas/metadatas.service", () => ({
  MetadatasService: class {},
}));

jest.mock("src/common/utils/quality.utils", () => ({
  calculateIQ: jest.fn().mockResolvedValue(75),
}));

import { Permission, Prisma } from "@prisma/client";
import { ConflictException, NotFoundException } from "@nestjs/common";
import { calculateIQ } from "src/common/utils/quality.utils";
import { CheckPermissions } from "src/common/service/check-permissions.service";
import { ContactAdminService } from "src/common/service/contact-admin.service";
import { PrismaService } from "src/prisma/prisma.service";
import { APP_PERMISSIONS } from "src/common/utils/types";
import { Requestor } from "src/user/entities/user.entity";
import {
  ApplicationService,
  describeBlockingDependency,
  objectEntries,
} from "./application.service";
import { ApplicationSearchDto } from "./dto/search-application.dto";
import { ApplicationRepository } from "./infrastructure/repository/application.repository";
import { PrismaQueryBuilder } from "./prisma-query-builder.service";
import { ApplicationSearchService } from "./search/application-search.service";

describe("ApplicationService.search — recherche full-text (param q)", () => {
  const emptyResult = { results: [], total: 0, averageIq: 0 };
  const requestor = { email: "user@example.com" } as unknown as Requestor;

  const setup = (
    fullTextIds: string[] = ["app-x"],
    matching: { id: string; quality: number | null }[] = [],
  ) => {
    // Reproduit la logique réelle de ApplicationRepository.findMatchingApplicationsPage
    // (total/IQ moyen dérivés de `matching`, ids ordonnés via le callback fourni par le
    // service) sans passer par Prisma — on garde `orderedIds` dans le résultat pour que
    // les tests puissent vérifier l'ordre choisi (pertinence ou tri SQL brut).
    const buildMatchingPageResult = async (
      computeOrderedIds: (m: typeof matching) => Promise<string[]> | string[],
    ) => {
      const orderedIds = await computeOrderedIds(matching);
      const qualities = matching
        .map((app) => app.quality)
        .filter((quality): quality is number => quality !== null);
      const averageIq = qualities.length
        ? qualities.reduce((sum, quality) => sum + quality, 0) /
          qualities.length
        : 0;
      return { results: [], total: matching.length, averageIq, orderedIds };
    };

    const applicationRepository = {
      findApplications: jest.fn().mockResolvedValue(emptyResult),
      findMatchingApplicationsPage: jest
        .fn()
        .mockImplementation(
          (
            _filters: unknown,
            _where: unknown,
            computeOrderedIds: (
              m: typeof matching,
            ) => Promise<string[]> | string[],
          ) => buildMatchingPageResult(computeOrderedIds),
        ),
    };
    const prismaQueryBuilder = {
      // Un nouvel objet à chaque appel : le service y pousse le filtre `id IN`.
      buildSearchWhere: jest.fn().mockImplementation(async () => ({
        AND: [] as Prisma.ApplicationWhereInput[],
      })),
      buildOrderBy: jest.fn().mockReturnValue({}),
      isRawSort: jest.fn().mockReturnValue(false),
      sortApplicationIdsRaw: jest.fn().mockResolvedValue([]),
    };
    const applicationSearchService = {
      fullTextSearch: jest
        .fn()
        .mockResolvedValue(
          fullTextIds.map((id, i) => ({ id, rank: 1 - i / 10 })),
        ),
      fullTextSearchPrefix: jest
        .fn()
        .mockResolvedValue(
          fullTextIds.map((id, i) => ({ id, rank: 1 - i / 10 })),
        ),
    };
    const checkPermissions = {
      can: jest.fn().mockResolvedValue(true),
    };

    const service = new ApplicationService(
      {} as unknown as PrismaService,
      applicationRepository as unknown as ApplicationRepository,
      {} as never,
      {} as never,
      {} as never,
      prismaQueryBuilder as unknown as PrismaQueryBuilder,
      checkPermissions as unknown as CheckPermissions,
      applicationSearchService as unknown as ApplicationSearchService,
      {} as never,
      {} as never,
    );

    return {
      service,
      applicationRepository,
      prismaQueryBuilder,
      applicationSearchService,
    };
  };

  it("sans q : passe par findApplications, sans appeler le moteur full-text", async () => {
    const { service, applicationRepository, applicationSearchService } =
      setup();

    await service.search({ pageSize: 15 } as ApplicationSearchDto, requestor);

    expect(applicationSearchService.fullTextSearch).not.toHaveBeenCalled();
    expect(applicationRepository.findApplications).toHaveBeenCalledTimes(1);
    expect(
      applicationRepository.findMatchingApplicationsPage,
    ).not.toHaveBeenCalled();
  });

  it("avec q : interroge le moteur, restreint aux ids trouvés et trie par pertinence", async () => {
    const { service, applicationRepository, applicationSearchService } = setup(
      ["app-x", "app-y"],
      [
        { id: "app-y", quality: 40 },
        { id: "app-x", quality: 80 },
      ],
    );

    await service.search(
      { q: "gestion factures" } as ApplicationSearchDto,
      requestor,
    );

    expect(applicationSearchService.fullTextSearch).toHaveBeenCalledWith(
      "gestion factures",
      requestor,
    );
    expect(applicationSearchService.fullTextSearch.mock.calls[0][1]).toBe(
      requestor,
    );
    // Tri par pertinence => une passe filtrée + page chargées dans la même transaction.
    expect(
      applicationRepository.findMatchingApplicationsPage,
    ).toHaveBeenCalledTimes(1);
    expect(applicationRepository.findApplications).not.toHaveBeenCalled();

    const [, where] =
      applicationRepository.findMatchingApplicationsPage.mock.calls[0];
    expect(where.AND).toContainEqual({ id: { in: ["app-x", "app-y"] } });

    // La page est chargée dans l'ordre de pertinence du moteur (app-x d'abord),
    // pas dans l'ordre de la passe filtrée.
    const { orderedIds } =
      await applicationRepository.findMatchingApplicationsPage.mock.results[0]
        .value;
    expect(orderedIds).toEqual(["app-x", "app-y"]);
  });

  it("avec q : total et IQ moyen calculés depuis la passe filtrée", async () => {
    const { service } = setup(
      ["app-x", "app-y"],
      [
        { id: "app-x", quality: 80 },
        { id: "app-y", quality: 40 },
      ],
    );

    const result = await service.search(
      { q: "gestion" } as ApplicationSearchDto,
      requestor,
    );

    expect(result.total).toBe(2);
    expect(result.averageIq).toBe(60);
  });

  it("avec qPrefix : utilise le moteur préfixe (prioritaire sur q) et trie par pertinence", async () => {
    const { service, applicationRepository, applicationSearchService } = setup(
      ["app-x"],
      [{ id: "app-x", quality: 50 }],
    );

    await service.search(
      { qPrefix: "tow muel", q: "ignore" } as ApplicationSearchDto,
      requestor,
    );

    expect(applicationSearchService.fullTextSearchPrefix).toHaveBeenCalledWith(
      "tow muel",
      requestor,
    );
    expect(applicationSearchService.fullTextSearchPrefix.mock.calls[0][1]).toBe(
      requestor,
    );
    expect(applicationSearchService.fullTextSearch).not.toHaveBeenCalled();
    expect(
      applicationRepository.findMatchingApplicationsPage,
    ).toHaveBeenCalledTimes(1);
  });

  it("avec q ET un tri explicite : conserve le filtre full-text mais respecte le tri demandé", async () => {
    const { service, applicationRepository, applicationSearchService } =
      setup();

    await service.search(
      {
        q: "facture",
        sortBy: "quality",
        order: "desc",
      } as ApplicationSearchDto,
      requestor,
    );

    expect(applicationSearchService.fullTextSearch).toHaveBeenCalledWith(
      "facture",
      requestor,
    );
    // Tri explicite (quality) => findApplications classique, pas le tri pertinence.
    expect(applicationRepository.findApplications).toHaveBeenCalledTimes(1);
    expect(
      applicationRepository.findMatchingApplicationsPage,
    ).not.toHaveBeenCalled();

    const [, where] = applicationRepository.findApplications.mock.calls[0];
    expect(where.AND).toContainEqual({ id: { in: ["app-x"] } });
  });

  it("avec un tri SQL brut : une seule passe filtrée puis tri des ids", async () => {
    const { service, applicationRepository, prismaQueryBuilder } = setup(
      [],
      [
        { id: "app-a", quality: 20 },
        { id: "app-b", quality: 60 },
      ],
    );
    prismaQueryBuilder.isRawSort.mockReturnValue(true);
    prismaQueryBuilder.sortApplicationIdsRaw.mockResolvedValue([
      "app-b",
      "app-a",
    ]);

    const result = await service.search(
      { sortBy: "moa", order: "asc" } as ApplicationSearchDto,
      requestor,
    );

    expect(
      applicationRepository.findMatchingApplicationsPage,
    ).toHaveBeenCalledTimes(1);
    expect(prismaQueryBuilder.sortApplicationIdsRaw).toHaveBeenCalledWith(
      ["app-a", "app-b"],
      "moa",
      "asc",
      undefined,
    );
    const { orderedIds } =
      await applicationRepository.findMatchingApplicationsPage.mock.results[0]
        .value;
    expect(orderedIds).toEqual(["app-b", "app-a"]);
    expect(result.total).toBe(2);
    expect(result.averageIq).toBe(40);
  });

  it("sans aucune permission : renvoie un résultat vide", async () => {
    const { service, applicationRepository } = setup();
    // Force les deux permissions à false.
    const checkPermissions = (
      service as unknown as { checkPermissions: { can: jest.Mock } }
    ).checkPermissions;
    checkPermissions.can.mockResolvedValue(false);

    const result = await service.search(
      { q: "facture" } as ApplicationSearchDto,
      requestor,
    );

    expect(result).toEqual({
      results: [],
      total: 0,
      averageIq: 0,
      technicalDebtPoints: [],
    });
    expect(applicationRepository.findApplications).not.toHaveBeenCalled();
    expect(
      applicationRepository.findMatchingApplicationsPage,
    ).not.toHaveBeenCalled();
  });

  it("avec q : ignore les applications sans IQ (statut exclu) dans le calcul de l'IQ moyen", async () => {
    const { service } = setup(
      ["app-x", "app-y", "app-z"],
      [
        { id: "app-x", quality: 80 },
        { id: "app-y", quality: null },
        { id: "app-z", quality: 40 },
      ],
    );

    const result = await service.search(
      { q: "gestion" } as ApplicationSearchDto,
      requestor,
    );

    expect(result.total).toBe(3);
    expect(result.averageIq).toBe(60);
  });
});

describe("ApplicationService.updateApplicationQuality", () => {
  const mockedCalculateIQ = calculateIQ as jest.Mock;

  beforeEach(() => {
    mockedCalculateIQ.mockClear();
  });

  const setup = (currentStatus: { status: string } | null) => {
    const prisma = {
      application: {
        findUnique: jest
          .fn()
          .mockResolvedValue(
            currentStatus ? { id: "app-1", currentStatus } : { id: "app-1" },
          ),
        update: jest.fn().mockResolvedValue({}),
      },
    };

    const service = new ApplicationService(
      prisma as unknown as PrismaService,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    return { service, prisma };
  };

  it("statut decommissioned : réinitialise l'IQ à null sans recalculer", async () => {
    const { service, prisma } = setup({ status: "decommissioned" });

    await service.updateApplicationQuality("app-1");

    expect(mockedCalculateIQ).not.toHaveBeenCalled();
    expect(prisma.application.update).toHaveBeenCalledWith({
      where: { id: "app-1" },
      data: { quality: null },
    });
  });

  it("statut deleted : réinitialise l'IQ à null sans recalculer", async () => {
    const { service, prisma } = setup({ status: "deleted" });

    await service.updateApplicationQuality("app-1");

    expect(mockedCalculateIQ).not.toHaveBeenCalled();
    expect(prisma.application.update).toHaveBeenCalledWith({
      where: { id: "app-1" },
      data: { quality: null },
    });
  });

  it("autre statut : recalcule l'IQ normalement", async () => {
    const { service, prisma } = setup({ status: "in_production" });

    await service.updateApplicationQuality("app-1");

    expect(mockedCalculateIQ).toHaveBeenCalledWith("app-1", prisma);
    expect(prisma.application.update).toHaveBeenCalledWith({
      where: { id: "app-1" },
      data: { quality: 75 },
    });
  });
});

describe("ApplicationService.getContactAdmin", () => {
  type ScopedAdmin = {
    email: string;
    lastPermissionChangeAt: Date | null;
    scopeOrganization: { path: string };
  };

  const setup = ({
    actors = [] as { organization: { path: string } | null }[],
    businessDivision = null as { organizations: { path: string }[] } | null,
    scopedAdmins = [] as ScopedAdmin[],
    globalAdmin = null as { email: string } | null,
  }: {
    actors?: { organization: { path: string } | null }[];
    businessDivision?: { organizations: { path: string }[] } | null;
    scopedAdmins?: ScopedAdmin[];
    globalAdmin?: { email: string } | null;
  }) => {
    const findManyUser = jest.fn().mockResolvedValue(scopedAdmins);
    const findFirstUser = jest.fn().mockResolvedValue(globalAdmin);
    const prisma = {
      actor: {
        findMany: jest.fn().mockResolvedValue(actors),
      },
      businessDivision: {
        findFirst: jest.fn().mockResolvedValue(businessDivision),
      },
      user: {
        findMany: findManyUser,
        findFirst: findFirstUser,
      },
    };

    const service = new ApplicationService(
      prisma as unknown as PrismaService,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      new ContactAdminService(prisma as unknown as PrismaService),
    );

    return { service, findManyUser, findFirstUser };
  };

  const scopedAdmin = (email: string, path: string): ScopedAdmin => ({
    email,
    lastPermissionChangeAt: null,
    scopeOrganization: { path },
  });

  it("acteur dans le périmètre : renvoie l'admin local le plus proche", async () => {
    const { service } = setup({
      actors: [{ organization: { path: "/MI/DNUM/SG" } }],
      scopedAdmins: [
        scopedAdmin("mi-admin@example.com", "/MI"),
        scopedAdmin("local-admin@example.com", "/MI/DNUM"),
      ],
    });

    const result = await service.getContactAdmin("app-1");

    expect(result).toEqual({
      email: "local-admin@example.com",
      source: "local",
    });
  });

  it("directions métier : dérive aussi le périmètre depuis leurs organisations", async () => {
    const { service } = setup({
      businessDivision: { organizations: [{ path: "/MI/DNUM" }] },
      scopedAdmins: [scopedAdmin("moa-admin@example.com", "/MI/DNUM")],
    });

    const result = await service.getContactAdmin("app-1");

    expect(result).toEqual({
      email: "moa-admin@example.com",
      source: "local",
    });
  });

  it("aucun admin local trouvé : bascule sur l'admin global le plus récent", async () => {
    const { service } = setup({
      actors: [{ organization: { path: "/MI/DNUM/SG" } }],
      scopedAdmins: [scopedAdmin("other@example.com", "/ABCD")],
      globalAdmin: { email: "global-admin@example.com" },
    });

    const result = await service.getContactAdmin("app-1");

    expect(result).toEqual({
      email: "global-admin@example.com",
      source: "global",
    });
  });

  it("application sans acteur ni direction métier : cherche directement un admin global", async () => {
    const { service, findManyUser, findFirstUser } = setup({
      globalAdmin: { email: "global-admin@example.com" },
    });

    const result = await service.getContactAdmin("app-1");

    expect(result).toEqual({
      email: "global-admin@example.com",
      source: "global",
    });
    expect(findManyUser).not.toHaveBeenCalled();
    expect(findFirstUser).toHaveBeenCalledTimes(1);
  });

  it("aucun admin en base : retombe sur l'adresse support statique", async () => {
    const { service } = setup({});

    const result = await service.getContactAdmin("app-1");

    expect(result).toEqual({
      email: "support-referentiel-applications@interieur.gouv.fr",
      source: "support",
    });
  });
});

describe("ApplicationService.deleteApplication — erreurs de suppression (#2542)", () => {
  const prismaError = (code: string, meta?: Record<string, unknown>) =>
    new Prisma.PrismaClientKnownRequestError("constraint failed", {
      code,
      clientVersion: "test",
      meta,
    });

  const setup = (
    deleteResult: Promise<void>,
    existing: unknown = { id: "app-1" },
  ) => {
    const applicationRepository = {
      findById: jest.fn().mockResolvedValue(existing),
      delete: jest.fn().mockReturnValue(deleteResult),
    };
    const applicationSearchService = { scheduleRefresh: jest.fn() };
    const service = new ApplicationService(
      {} as unknown as PrismaService,
      applicationRepository as unknown as ApplicationRepository,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      applicationSearchService as unknown as ApplicationSearchService,
      {} as never,
      {} as never,
    );
    return { service, applicationRepository, applicationSearchService };
  };

  it("supprime la fiche puis replanifie l'index de recherche", async () => {
    const { service, applicationRepository, applicationSearchService } = setup(
      Promise.resolve(),
    );

    await service.deleteApplication("app-1");

    expect(applicationRepository.delete).toHaveBeenCalledWith("app-1");
    expect(applicationSearchService.scheduleRefresh).toHaveBeenCalledTimes(1);
  });

  it("fiche inconnue : 404 sans tenter la suppression", async () => {
    const { service, applicationRepository } = setup(Promise.resolve(), null);

    await expect(service.deleteApplication("nope")).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(applicationRepository.delete).not.toHaveBeenCalled();
  });

  it("contrainte bloquante (P2003) : 409 qui nomme la dépendance, sans rafraîchir l'index", async () => {
    const { service, applicationSearchService } = setup(
      Promise.reject(
        prismaError("P2003", {
          modelName: "Application",
          field_name: "ReportHistory_reportId_fkey (index)",
        }),
      ),
    );

    const failure = service.deleteApplication("app-1");
    await expect(failure).rejects.toBeInstanceOf(ConflictException);
    await expect(failure).rejects.toThrow(
      "Report history prevents deletion of this application.",
    );
    expect(applicationSearchService.scheduleRefresh).not.toHaveBeenCalled();
  });

  it("renvoie le conflit générique pour une autre dépendance bloquante", async () => {
    const { service } = setup(Promise.reject(prismaError("P2003")));

    await expect(service.deleteApplication("app-1")).rejects.toMatchObject({
      status: 409,
      response: {
        code: "APPLICATION_DELETE_DEPENDENCIES",
        message: "Related data prevents deletion of this application.",
      },
    });
  });

  it("fiche disparue entre le contrôle et la suppression (P2025) : 404", async () => {
    const { service } = setup(Promise.reject(prismaError("P2025")));

    await expect(service.deleteApplication("app-1")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it.each([new Error("db down"), prismaError("P1001")])(
    "propage toute autre erreur de suppression",
    async (boom) => {
      const { service } = setup(Promise.reject(boom));

      await expect(service.deleteApplication("app-1")).rejects.toBe(boom);
    },
  );
});

describe("describeBlockingDependency", () => {
  it.each([
    ["History_app_id_fkey (index)", "History.app_id"],
    ["History_fkey", "History_fkey"],
    ["History__fkey", "History__fkey"],
  ])(
    "analyse la contrainte %s sans perdre le nom de champ",
    (constraint, expected) => {
      expect(describeBlockingDependency({ constraint })).toBe(expected);
    },
  );
  it("traduit le nom de contrainte Prisma en modèle.champ", () => {
    expect(
      describeBlockingDependency({
        field_name: "ReportHistory_reportId_fkey (index)",
      }),
    ).toBe("ReportHistory.reportId");
  });

  it("retombe sur la valeur brute ou un libellé neutre", () => {
    expect(describeBlockingDependency({ constraint: "custom_check" })).toBe(
      "custom_check",
    );
    expect(describeBlockingDependency(undefined)).toBe("dépendance inconnue");
  });
});

describe("ApplicationService.update — protection des champs (B22)", () => {
  const requestor = {
    id: "user-1",
    permissions: [],
    additionalPermissions: [],
  } as unknown as Requestor;

  const setup = (appPermissions: APP_PERMISSIONS[]) => {
    const prisma = {
      application: {
        findUnique: jest.fn().mockResolvedValue({ id: "app-1" }),
        update: jest.fn().mockResolvedValue({ id: "app-1" }),
      },
      qualityCampaignTarget: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const checkPermissions = new CheckPermissions({} as never, {} as never);
    const resolveAppPermissions = jest
      .spyOn(checkPermissions, "resolveAppPermissions")
      .mockResolvedValue(appPermissions);
    const service = new ApplicationService(
      prisma as unknown as PrismaService,
      {
        findById: jest.fn().mockResolvedValue({ id: "app-1" }),
      } as unknown as ApplicationRepository,
      {} as never,
      { createMetadata: jest.fn() } as never,
      {} as never,
      {} as never,
      checkPermissions,
      { scheduleRefresh: jest.fn() } as unknown as ApplicationSearchService,
      {} as never,
      {} as never,
    );
    return { service, prisma, resolveAppPermissions };
  };

  const updatedData = (prisma: ReturnType<typeof setup>["prisma"]) =>
    prisma.application.update.mock.calls[0][0].data;

  it.each([
    { logo: "https://example.test/new.png" },
    { logo: "https://example.test/new.png", label: "Nouveau libellé" },
    { logo: "" },
    { label: "Logo inchangé" },
  ])("transmet les champs du PATCH à Prisma : %j", async (data) => {
    const { service, prisma } = setup([Permission.AppWrite]);

    await service.update({ applicationId: "app-1", data, requestor });

    expect(updatedData(prisma)).toEqual(data);
  });

  it("résout les permissions sur l'application ciblée, sans état préalable sur le requestor", async () => {
    const { service, prisma, resolveAppPermissions } = setup([
      Permission.AppWrite,
      Permission.AppWritePriority,
    ]);

    await service.update({
      applicationId: "app-1",
      data: { label: "App", priorityRestart: "P1" } as never,
      requestor,
    });

    expect(resolveAppPermissions).toHaveBeenCalledTimes(1);
    expect(resolveAppPermissions).toHaveBeenCalledWith("app-1", requestor);
    expect(updatedData(prisma)).toMatchObject({ priorityRestart: "P1" });
    expect(requestor).not.toHaveProperty("appPerms");
  });

  it("sans AppWritePriority sur l'application : priorityRestart est ignoré", async () => {
    const { service, prisma } = setup([Permission.AppWrite]);

    await service.update({
      applicationId: "app-1",
      data: { label: "App", priorityRestart: "P1" } as never,
      requestor,
    });

    expect(updatedData(prisma)).not.toHaveProperty("priorityRestart");
  });

  it("AppWritePriority seul : seule la priorité est écrite", async () => {
    const { service, prisma } = setup([Permission.AppWritePriority]);

    await service.update({
      applicationId: "app-1",
      data: {
        label: "App",
        logo: "https://example.test/new.png",
        priorityRestart: "P1",
      } as never,
      requestor,
    });

    expect(updatedData(prisma)).not.toHaveProperty("label");
    expect(updatedData(prisma)).not.toHaveProperty("logo");
  });
});

it("préserve les clés et les valeurs falsy dans les entrées de l’objet", () => {
  expect(objectEntries({ quality: 0, label: "", active: false })).toEqual([
    ["quality", 0],
    ["label", ""],
    ["active", false],
  ]);
});
