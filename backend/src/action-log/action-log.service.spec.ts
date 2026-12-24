import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import type { PrismaService } from "src/prisma/prisma.service";
import { ActionLogController } from "./action-log.controller";
import { ActionLogService } from "./action-log.service";
import { ActionLogFiltersDto } from "./dto/action-log.dto";

describe("ActionLogService & ActionLogFiltersDto (#2228)", () => {
  const createService = () => {
    const paginate = jest.fn().mockResolvedValue({ results: [], total: 0 });
    const service = new ActionLogService({
      actionLog: { paginate },
    } as unknown as PrismaService);
    return { service, paginate };
  };

  it("liste le journal sans filtre avec un tri déterministe par date puis identifiant", async () => {
    const { service, paginate } = createService();

    await service.findAllPaginated({});

    expect(paginate).toHaveBeenCalledWith({
      where: {},
      page: undefined,
      pageSize: undefined,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { user: true, impersonator: true },
    });
  });

  it("accepte chacune des bornes temporelles séparément et ignore les textes uniquement composés d'espaces", async () => {
    const { service, paginate } = createService();

    await service.findAllPaginated({
      createdAtGte: "2026-01-01T00:00:00.000Z",
    });
    expect(paginate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          createdAt: { gte: new Date("2026-01-01T00:00:00.000Z") },
        },
      }),
    );

    await service.findAllPaginated({
      createdAtLte: "2026-12-31T23:59:59.000Z",
      userEmail: "   ",
      impersonatorEmail: "  ",
      search: "   ",
      impersonatedOnly: false,
    });

    expect(paginate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: {
          createdAt: { lte: new Date("2026-12-31T23:59:59.000Z") },
        },
      }),
    );
  });

  it("combine en intersection période, méthode, identité effective, administrateur réel, impersonation seule et recherche libre", async () => {
    const { service, paginate } = createService();

    await service.findAllPaginated({
      page: 2,
      pageSize: 10,
      createdAtGte: "2026-01-01T00:00:00.000Z",
      createdAtLte: "2026-12-31T23:59:59.000Z",
      method: "PATCH",
      userEmail: "  cible@example.com ",
      impersonatorEmail: " admin@example.com  ",
      impersonatedOnly: true,
      search: " /users/ ",
    });

    expect(paginate).toHaveBeenCalledWith({
      where: {
        createdAt: {
          gte: new Date("2026-01-01T00:00:00.000Z"),
          lte: new Date("2026-12-31T23:59:59.000Z"),
        },
        method: "PATCH",
        user: {
          email: { equals: "cible@example.com", mode: "insensitive" },
        },
        impersonator: {
          email: { equals: "admin@example.com", mode: "insensitive" },
        },
        impersonatorId: { not: null },
        OR: [
          { path: { contains: "/users/", mode: "insensitive" } },
          {
            user: {
              email: { contains: "/users/", mode: "insensitive" },
            },
          },
          {
            impersonator: {
              email: { contains: "/users/", mode: "insensitive" },
            },
          },
        ],
      },
      page: 2,
      pageSize: 10,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { user: true, impersonator: true },
    });
  });

  it("délègue la requête validée depuis le contrôleur", async () => {
    const { service, paginate } = createService();
    const controller = new ActionLogController(service);

    await controller.findAll({ method: "POST", page: 0, pageSize: 20 });

    expect(paginate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { method: "POST" },
        page: 0,
        pageSize: 20,
      }),
    );
  });

  it("transforme et valide impersonatedOnly et method dans ActionLogFiltersDto", async () => {
    const validTrue = plainToInstance(ActionLogFiltersDto, {
      impersonatedOnly: "true",
      method: "DELETE",
    });
    expect(validTrue.impersonatedOnly).toBe(true);
    expect(await validate(validTrue)).toHaveLength(0);

    const validFalse = plainToInstance(ActionLogFiltersDto, {
      impersonatedOnly: "false",
      method: "PUT",
    });
    expect(validFalse.impersonatedOnly).toBe(false);
    expect(await validate(validFalse)).toHaveLength(0);

    const invalid = plainToInstance(ActionLogFiltersDto, {
      impersonatedOnly: "oui",
      method: "GET",
    });
    const errors = await validate(invalid);
    expect(errors.map((e) => e.property)).toEqual(
      expect.arrayContaining(["impersonatedOnly", "method"]),
    );
  });
});
