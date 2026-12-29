import { PrismaQueryBuilder } from "src/applications/prisma-query-builder.service";
import { ApplicationSearchFilters } from "src/applications/infrastructure/repository/application.repository.interface";
import { PrismaService } from "src/prisma/prisma.service";
import { QueryBuilderGroupActor } from "src/common/service/prisma-query-builder.service";
import { organizationApplicationsWhere } from "src/common/utils/application-scope";
import { delegateToService } from "src/permissions/delegated-auth";
import { impersonateWithinCeiling } from "src/permissions/impersonation-auth";
import { Requestor } from "src/user/entities/user.entity";
import { DIMA_FILLED_FIELDS } from "src/common/utils/compliance-presence.utils";
import { ForbiddenException } from "@nestjs/common";
import { Permission, Roles } from "@prisma/client";
import { EOL_SOON_MS } from "src/technology/utils/eol-status";

describe("PrismaQueryBuilder — filtre de fin de vie des technologies (#2524)", () => {
  const prisma = {
    $queryRaw: jest.fn().mockResolvedValue([]),
  } as unknown as PrismaService;
  const groupActor = {
    buildApplicationIds: jest.fn().mockReturnValue(""),
  } as unknown as QueryBuilderGroupActor;
  const builder = new PrismaQueryBuilder(prisma, groupActor);
  const requestor = {
    email: "reader@example.com",
    role: Roles.READER,
    permissions: [Permission.AppList],
    additionalPermissions: [Permission.TechnologyList],
  } as Requestor;
  const now = new Date("2026-10-15T12:00:00.000Z");
  const soon = new Date(now.getTime() + EOL_SOON_MS);

  beforeAll(() => jest.useFakeTimers({ now }));
  afterAll(() => jest.useRealTimers());

  it.each([
    ["eol", { eolDate: { lt: now } }],
    ["eol-soon", { eolDate: { gte: now, lt: soon } }],
    [
      "eoas-passed",
      {
        eoasDate: { lt: now },
        OR: [{ eolDate: null }, { eolDate: { gte: soon } }],
      },
    ],
  ] as const)(
    "%s applique en base les mêmes frontières exclusives que la vue transverse",
    async (technologyEolStatus, technologyWhere) => {
      const where = await builder.buildSearchWhere(
        { technologyEolStatus },
        requestor,
      );
      expect(where.AND).toContainEqual({
        technologies: { some: technologyWhere },
      });
    },
  );

  it("sans filtre, ne restreint pas les technologies et ne demande pas TechnologyList", async () => {
    const where = await builder.buildSearchWhere(
      {},
      {
        ...requestor,
        role: Roles.VISITOR,
        additionalPermissions: [],
      },
    );
    expect(where.AND).not.toContainEqual(
      expect.objectContaining({ technologies: expect.anything() }),
    );
  });

  it.each([Roles.READER, Roles.CONTRIBUTOR, Roles.ADMIN])(
    "%s doit posséder la capacité globale TechnologyList",
    async (role) => {
      await expect(
        builder.buildSearchWhere(
          { technologyEolStatus: "eol" },
          {
            ...requestor,
            role,
            additionalPermissions: [Permission.TechnologyRead],
          },
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    },
  );

  it("accepte la capacité issue des permissions globales du rôle", async () => {
    await expect(
      builder.buildSearchWhere(
        { technologyEolStatus: "eol" },
        {
          ...requestor,
          role: Roles.ADMIN,
          permissions: [Permission.AppList, Permission.TechnologyList],
          additionalPermissions: [],
        },
      ),
    ).resolves.toHaveProperty("AND");
  });

  it("refuse VISITOR même avec TechnologyList", async () => {
    await expect(
      builder.buildSearchWhere(
        { technologyEolStatus: "eol" },
        { ...requestor, role: Roles.VISITOR },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("refuse un périmètre sans chemin au lieu de le convertir en accès global", async () => {
    await expect(
      builder.buildSearchWhere(
        { technologyEolStatus: "eol" },
        { ...requestor, scopeOrganizationId: "scope-invalide" },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("combine le périmètre serveur avec tous les filtres du client et les restrictions habituelles", async () => {
    const organization = {
      OR: [
        { path: { equals: "MI/DNUM", mode: "insensitive" } },
        { path: { startsWith: "MI/DNUM/", mode: "insensitive" } },
      ],
    };
    const where = await builder.buildSearchWhere(
      { technologyEolStatus: "eol", search: "hors périmètre" },
      {
        ...requestor,
        scopeOrganizationId: "scope-dnum",
        scopeOrganization: { path: "MI/DNUM/" },
      } as Requestor,
      { actorEmail: requestor.email },
    );
    expect(where.AND).toContainEqual({
      OR: [
        { actors: { some: { organization } } },
        {
          businessDivisions: {
            some: { organizations: { some: organization } },
          },
        },
      ],
    });
    expect(where.AND).toContainEqual({
      OR: [
        {
          actors: {
            some: {
              email: { equals: requestor.email, mode: "insensitive" },
            },
          },
        },
      ],
    });
  });
});

describe("PrismaQueryBuilder — filtres de conformité", () => {
  const prisma = {
    $queryRaw: jest.fn().mockResolvedValue([]),
  } as unknown as PrismaService;
  const groupActor = {
    buildApplicationIds: jest.fn().mockReturnValue(""),
  } as unknown as QueryBuilderGroupActor;
  const requestor = { email: "user@example.com" } as unknown as Requestor;

  const builder = new PrismaQueryBuilder(prisma, groupActor);

  const buildAnd = async (filters: Partial<ApplicationSearchFilters>) => {
    const where = await builder.buildSearchWhere(
      filters as ApplicationSearchFilters,
      requestor,
    );
    return where.AND;
  };

  describe("critère booléen (PRA)", () => {
    it("présent → dima_recovery_plan: true", async () => {
      const and = await buildAnd({ compliancePresent__in: ["pra"] });
      expect(and).toContainEqual({ compliance: { dima_recovery_plan: true } });
    });

    it("absent → dima_recovery_plan: false (Non explicite)", async () => {
      const and = await buildAnd({ complianceAbsent__in: ["pra"] });
      expect(and).toContainEqual({ compliance: { dima_recovery_plan: false } });
    });

    it("non renseigné → NOT(dima_recovery_plan renseigné)", async () => {
      const and = await buildAnd({ complianceUnset__in: ["pra"] });
      expect(and).toContainEqual({
        NOT: { compliance: { dima_recovery_plan: { not: null } } },
      });
    });
  });

  describe("critère de présence (dima)", () => {
    const dimaFilledOr = DIMA_FILLED_FIELDS.map((field) => ({
      [field]: { not: null },
    }));

    it("présent → au moins un champ DIMA renseigné (durée, impact métier ou PRA)", async () => {
      const and = await buildAnd({ compliancePresent__in: ["dima"] });
      expect(and).toContainEqual({
        compliance: { OR: dimaFilledOr },
      });
    });

    it("absent → négation (aucun champ DIMA renseigné)", async () => {
      const and = await buildAnd({ complianceAbsent__in: ["dima"] });
      expect(and).toContainEqual({
        NOT: { compliance: { OR: dimaFilledOr } },
      });
    });

    it("ignore 'non renseigné' (pas de clause unset pour un critère de présence)", async () => {
      const and = await buildAnd({ complianceUnset__in: ["dima"] });
      expect(and).not.toContainEqual(
        expect.objectContaining({ compliance: expect.anything() }),
      );
    });
  });

  it("conserve la rétrocompatibilité de compliance__in (= présent)", async () => {
    const and = await buildAnd({ compliance__in: ["dsfr"] });
    expect(and).toContainEqual({ compliance: { dsfr_implemented: true } });
  });

  it("ignore les critères inconnus", async () => {
    const and = await buildAnd({ compliancePresent__in: ["inconnu"] });
    expect(and).not.toContainEqual(
      expect.objectContaining({ compliance: expect.anything() }),
    );
  });

  it("filtre IQ : iq__isNull=true ajoute les applications sans IQ à la plage", async () => {
    const and = await buildAnd({ iqGte: 50, iqLte: 80, iq__isNull: true });
    expect(and).toContainEqual({
      OR: [{ quality: { gte: 50, lte: 80 } }, { quality: null }],
    });
  });

  it("filtre IQ : sans iq__isNull, seule la plage s'applique (applications sans IQ exclues)", async () => {
    const and = await buildAnd({ iqGte: 50, iqLte: 80 });
    expect(and).toContainEqual({
      OR: [{ quality: { gte: 50, lte: 80 } }],
    });
  });
});

describe("PrismaQueryBuilder — filtre de corrélation (#2287)", () => {
  const prisma = {
    $queryRaw: jest.fn().mockResolvedValue([]),
  } as unknown as PrismaService;
  const groupActor = {
    buildApplicationIds: jest.fn().mockReturnValue(""),
  } as unknown as QueryBuilderGroupActor;
  const requestor = { email: "user@example.com" } as unknown as Requestor;

  const builder = new PrismaQueryBuilder(prisma, groupActor);

  const buildRelationAnd = async (
    filters: Partial<ApplicationSearchFilters>,
  ) => {
    const where = await builder.buildSearchWhere(
      filters as ApplicationSearchFilters,
      requestor,
    );
    // la requête de relations est le dernier bloc empilé dans le AND
    return where.AND[where.AND.length - 1];
  };

  // La corrélation est symétrique : la direction de stockage ne doit pas
  // influer sur le résultat de la recherche.
  const symmetricQuery = {
    OR: [
      {
        relationsAsSource: {
          some: { applicationTargetId: "app-a", type: "is_correlated_with" },
        },
      },
      {
        relationsAsTarget: {
          some: { applicationSourceId: "app-a", type: "is_correlated_with" },
        },
      },
    ],
  };

  it("INCLUDE : retient les applications corrélées dans un sens comme dans l'autre", async () => {
    const relationAnd = await buildRelationAnd({
      is_correlated_with: "INCLUDE",
      relationAppId: "app-a",
    });

    expect(relationAnd).toEqual({ AND: [{ OR: [symmetricQuery] }] });
  });

  it("EXCLUDE : écarte les deux directions", async () => {
    const relationAnd = await buildRelationAnd({
      is_correlated_with: "EXCLUDE",
      relationAppId: "app-a",
    });

    expect(relationAnd).toEqual({ AND: [{ NOT: symmetricQuery }] });
  });

  it("NEUTRAL : n'ajoute aucune contrainte", async () => {
    const relationAnd = await buildRelationAnd({
      is_correlated_with: "NEUTRAL",
      relationAppId: "app-a",
    });

    expect(relationAnd).toEqual({ AND: [] });
  });
});

/**
 * #2416 — « Mes applications » doit rester cloisonné à l'organisation. Le filtre appariait
 * les acteurs groupe sur leur seul `actorTypeId`, un identifiant de table de référence
 * GLOBALE : toute application portant un acteur groupe du même type remontait comme
 * « mienne », même si son acteur groupe appartenait à une autre organisation.
 */
describe("PrismaQueryBuilder — filtre « Mes applications » (#2416, #3648)", () => {
  const requestor = {
    email: "user@example.com",
    role: Roles.READER,
    organization: { path: "TOTO/TUTU/BUREAU" },
    additionalPermissions: [],
  } as Requestor;
  const admin = {
    ...requestor,
    email: "admin@example.com",
    role: Roles.ADMIN,
    scopeOrganizationId: "org",
    scopeOrganization: { id: "org", path: "TOTO/TUTU" },
  } as Requestor;
  const query = jest.fn();
  const builder = new PrismaQueryBuilder(
    { $queryRaw: query } as unknown as PrismaService,
    new QueryBuilderGroupActor(),
  );

  beforeEach(() => query.mockReset().mockResolvedValue([]));

  const buildMyApplicationsClause = async (coveredApplicationIds: string[]) => {
    query.mockResolvedValue(
      coveredApplicationIds.map((applicationId) => ({ applicationId })),
    );
    const where = await builder.buildSearchWhere(
      { myApplications: true },
      requestor,
    );
    return where.AND.find((clause) => "OR" in clause) as { OR: unknown[] };
  };

  it("restreint aux applications réellement couvertes, jamais à un type d'acteur", async () => {
    const clause = await buildMyApplicationsClause(["app-couverte"]);

    expect(clause.OR).toContainEqual({ id: { in: ["app-couverte"] } });
    expect(JSON.stringify(clause)).not.toContain("actorTypeId");
  });

  it("conserve l'appariement de l'utilisateur par email", async () => {
    const clause = await buildMyApplicationsClause([]);

    expect(clause.OR).toContainEqual({
      actors: {
        some: { email: { equals: "user@example.com", mode: "insensitive" } },
      },
    });
  });

  it("n'élargit à aucune application quand aucun acteur groupe ne couvre l'utilisateur", async () => {
    const clause = await buildMyApplicationsClause([]);

    expect(clause.OR).toHaveLength(1);
  });

  it("réunit le périmètre et les affectations individuelles et de groupe uniquement si le filtre est actif", async () => {
    const scope = organizationApplicationsWhere("TOTO/TUTU");
    const all = await builder.buildSearchWhere({}, admin);
    expect(all.AND).not.toContainEqual(scope);
    expect(query).not.toHaveBeenCalled();
    query.mockResolvedValue([{ applicationId: "groupe" }]);
    const filtered = await builder.buildSearchWhere(
      { myApplications: true },
      admin,
    );
    expect(filtered.AND).not.toContainEqual(scope);
    expect(filtered.AND).toContainEqual({
      OR: [
        scope,
        {
          actors: {
            some: { email: { equals: admin.email, mode: "insensitive" } },
          },
        },
        { id: { in: ["groupe"] } },
      ],
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("maintient la restriction technologique même pour les affectations personnelles", async () => {
    const where = await builder.buildSearchWhere(
      { myApplications: true, technologyEolStatus: "eol" },
      { ...admin, additionalPermissions: [Permission.TechnologyList] },
    );
    expect(where.AND).toContainEqual(
      organizationApplicationsWhere("TOTO/TUTU"),
    );
  });

  it("conserve la recherche de l’administrateur global sans résoudre les groupes", async () => {
    const user = {
      ...admin,
      scopeOrganizationId: null,
      scopeOrganization: null,
    };
    const filters = { search: "portail", currentStatus__isNull: true };
    const where = await builder.buildSearchWhere(
      { ...filters, myApplications: true },
      user,
    );
    expect(where).toEqual(await builder.buildSearchWhere(filters, user));
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    ["délégation", delegateToService(admin, admin)],
    ["impersonation", impersonateWithinCeiling(admin, admin)],
  ] as const)(
    "ne dépasse pas le périmètre imposé à un administrateur en %s",
    async (_, user) => {
      const { AND } = await builder.buildSearchWhere(
        { myApplications: true },
        user,
      );
      expect(AND).toContainEqual(organizationApplicationsWhere("TOTO/TUTU"));
      expect(query).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["délégation", delegateToService(admin, requestor)],
    ["impersonation", impersonateWithinCeiling(admin, requestor)],
  ] as const)(
    "croise les affectations du lecteur et le périmètre en cas de %s",
    async (_, user) => {
      query.mockResolvedValue([{ applicationId: "groupe" }]);
      const { AND } = await builder.buildSearchWhere(
        { myApplications: true },
        user,
      );
      expect(AND).toContainEqual(organizationApplicationsWhere("TOTO/TUTU"));
      expect(AND).toContainEqual({
        OR: [
          {
            actors: {
              some: { email: { equals: user.email, mode: "insensitive" } },
            },
          },
          { id: { in: ["groupe"] } },
        ],
      });
    },
  );
});

describe("PrismaQueryBuilder — ordre des NULL au tri", () => {
  const prisma = {
    $queryRaw: jest.fn().mockResolvedValue([]),
  } as unknown as PrismaService;
  const groupActor = {
    buildApplicationIds: jest.fn().mockReturnValue(""),
  } as unknown as QueryBuilderGroupActor;

  const builder = new PrismaQueryBuilder(prisma, groupActor);

  // #2563 a passé l'IQ à null pour les applications décommissionnées ou supprimées.
  // PostgreSQL classant les NULL en premier sur un ORDER BY … DESC, ces fiches
  // remontaient en tête d'un tri par IQ décroissant.
  it("classe les IQ absents en dernier, y compris en décroissant", () => {
    expect(builder.buildOrderBy("quality", "desc")).toEqual({
      quality: { sort: "desc", nulls: "last" },
    });
  });

  it("garde la même convention en croissant", () => {
    expect(builder.buildOrderBy("quality", "asc")).toEqual({
      quality: { sort: "asc", nulls: "last" },
    });
  });

  it("applique NULLS LAST au tri de repli sur le nom court", () => {
    expect(builder.buildOrderBy(undefined, "desc")).toEqual({
      shortName: { sort: "desc", nulls: "last" },
    });
    expect(builder.buildOrderBy("critere-inconnu", "asc")).toEqual({
      shortName: { sort: "asc", nulls: "last" },
    });
  });

  it("applique NULLS LAST aux colonnes nullables de la fiche conformité", () => {
    expect(builder.buildOrderBy("dima", "desc")).toEqual({
      compliance: { dima_duration_hours: { sort: "desc", nulls: "last" } },
    });
    expect(builder.buildOrderBy("homologationDateEnd", "desc")).toEqual({
      compliance: { homologation_date_end: { sort: "desc", nulls: "last" } },
    });
  });

  // Garde-fou de compilation : `label` est NOT NULL, Prisma refuse la forme
  // `{ sort, nulls }` sur ce champ.
  it("laisse les colonnes non nullables en forme simple", () => {
    expect(builder.buildOrderBy("label", "desc")).toEqual({ label: "desc" });
    expect(builder.buildOrderBy("applicationViews", "desc")).toEqual({
      applicationViews: { _count: "desc" },
    });
  });
});

describe("Tris et relations du catalogue", () => {
  const raw = jest.fn().mockResolvedValue([{ id: "b" }, { id: "a" }]);
  const builder = new PrismaQueryBuilder(
    { $queryRaw: raw } as never,
    undefined,
  );
  it.each([
    ["hostingSite", 'ho."site"'],
    ["hostingProviderDisplay", 'ho."provider"'],
    ["hostingPlatformDisplay", 'ho."platform"'],
    ["moe", "MOE"],
    ["hostingManager", "HEB"],
    ["rsimm", "RSSI"],
    ["tag", '"Tag"'],
    ["businessDivision", '"BusinessDivision"'],
    ["rgaa", '"score_percentage"'],
  ])("trie les identifiants selon %s", async (field, column) => {
    raw.mockClear();
    await expect(
      builder.sortApplicationIdsRaw(["a", "b"], field, "desc"),
    ).resolves.toEqual(["b", "a"]);
    const [sql] = raw.mock.calls[0];
    expect(sql.text).toContain("DESC");
    expect(sql.values).toContainEqual(["a", "b"]);
    expect([sql.text, ...sql.values].join(" ")).toContain(column);
  });
  it("préserve l'ordre pour un champ traité par Prisma", async () => {
    raw.mockClear();
    await expect(
      builder.sortApplicationIdsRaw(["a", "b"], "label", "asc"),
    ).resolves.toEqual(["a", "b"]);
    expect(raw).not.toHaveBeenCalled();
  });
  it.each(["INCLUDE", "EXCLUDE"] as const)(
    "combine le périmètre métier et la règle %s pour les relations",
    async (rule) => {
      const { AND } = await builder.buildSearchWhere(
        { is_part_of: rule, is_mediation_service: rule, relationAppId: "a" },
        {} as Requestor,
        { businessDivisionId: "division" },
      );
      expect(AND).toContainEqual({
        OR: [{ businessDivisions: { some: { id: "division" } } }],
      });
      const part = {
        relationsAsSource: {
          some: { type: "is_part_of", applicationTargetId: "a" },
        },
      };
      const mediated = {
        OR: [
          { relationsAsSource: { some: { mediationServiceId: "a" } } },
          { relationsAsTarget: { some: { mediationServiceId: "a" } } },
        ],
      };
      expect(AND).toContainEqual({
        AND:
          rule === "INCLUDE"
            ? [{ OR: [part, mediated] }]
            : [{ NOT: part }, { NOT: mediated }],
      });
    },
  );
});

describe("Bornes et valeurs neutres de la recherche", () => {
  const query = jest
    .fn()
    .mockResolvedValue([{ id: "a", applicationId: "group-app" }]);
  const builder = new PrismaQueryBuilder(
    { $queryRaw: query } as never,
    { buildApplicationIds: () => "query" } as never,
  );
  const user = {
    id: "u",
    email: "u@example.test",
    organization: { path: "A/B" },
  } as Requestor;
  it("inclut les applications sans statut et les droits des acteurs de groupe", async () => {
    const where = await builder.buildSearchWhere(
      { currentStatus__isNull: true, myApplications: true },
      user,
    );
    expect(JSON.stringify(where)).toContain('"currentStatus":null');
    expect(JSON.stringify(where)).toContain("group-app");
  });
  it("ignore les critères de conformité inconnus et les relations neutres", async () => {
    const base = await builder.buildSearchWhere({}, user);
    const where = await builder.buildSearchWhere(
      {
        complianceAbsent__in: ["future-criterion"],
        is_part_of: "NEUTRAL",
        is_correlated_with: "NEUTRAL",
        is_mediation_service: "NEUTRAL",
        relationAppId: "app",
      } as never,
      user,
    );
    expect(where).toEqual(base);
  });
  it("trie le nom historique d'hébergement et construit le filtre d'année absent", async () => {
    query.mockClear();
    expect(
      await builder.sortApplicationIdsRaw(["a"], "hostingDisplay", "asc"),
    ).toEqual(["a"]);
    expect(query).toHaveBeenCalledTimes(1);
    expect(builder.isRawSort(undefined)).toBe(false);
    expect(
      await builder.sortApplicationIdsRaw([], "hostingDisplay", "asc"),
    ).toEqual([]);
    expect(
      await builder.sortApplicationIdsRaw(["a"], "technicalMaturity", "asc"),
    ).toEqual(["a"]);
    expect(builder.buildOrderBy("unknown", undefined)).toEqual({
      shortName: { sort: "asc", nulls: "last" },
    });
    expect(builder.buildTechnicalDebtInfo()).toEqual({
      technicalDebtInfo: { some: {} },
    });
  });
});
