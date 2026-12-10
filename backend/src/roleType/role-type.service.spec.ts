import { ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { PrismaService } from "src/prisma/prisma.service";
import { initialRolePermissions } from "./initial-role-permissions";
import { RoleTypeController } from "./role-type.controller";
import { RoleTypeModule } from "./role-type.module";
import { RoleTypeService } from "./role-type.service";

const { AppWritePriority: _omitted, ...expectedMatrixPermissions } =
  initialRolePermissions;

describe("RoleTypeService & RoleTypeController", () => {
  const findMany = jest.fn();
  const findUnique = jest.fn();
  const findFirst = jest.fn();
  const create = jest.fn();
  const deleteMany = jest.fn();

  const prisma = {
    roleType: {
      findMany,
      findUnique,
      findFirst,
      create,
      deleteMany,
    },
  } as unknown as PrismaService;

  let service: RoleTypeService;
  let controller: RoleTypeController;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new RoleTypeService(prisma);
    controller = new RoleTypeController(service);
  });

  it("expose un module NestJS valide", () => {
    expect(new RoleTypeModule()).toBeInstanceOf(RoleTypeModule);
  });

  it("findAll retourne la synthèse des types de rôles avec le nombre de types d'acteurs associés", async () => {
    findMany.mockResolvedValue([
      {
        id: "role-1",
        code: "FREE",
        label: "Rôle libre",
        description: null,
        isSystem: false,
        _count: { actorTypes: 0 },
      },
      {
        id: "role-2",
        code: "SSI",
        label: "Sécurité des SI",
        description: "Habilitations SSI",
        isSystem: true,
        _count: { actorTypes: 2 },
      },
    ]);

    const result = await controller.findAll();

    expect(findMany).toHaveBeenCalledWith({
      orderBy: [{ label: "asc" }, { code: "asc" }],
      include: { _count: { select: { actorTypes: true } } },
    });
    expect(result).toEqual([
      {
        id: "role-1",
        code: "FREE",
        label: "Rôle libre",
        description: null,
        isSystem: false,
        actorTypesCount: 0,
      },
      {
        id: "role-2",
        code: "SSI",
        label: "Sécurité des SI",
        description: "Habilitations SSI",
        isSystem: true,
        actorTypesCount: 2,
      },
    ]);
  });

  it("findOne retourne le détail complet et replie les permissions par défaut si absentes", async () => {
    findUnique.mockResolvedValueOnce({
      id: "role-2",
      code: "SSI",
      label: "Sécurité des SI",
      description: "Habilitations SSI",
      isSystem: false,
      permissions: { ...expectedMatrixPermissions, ComplianceRead: true },
      actorTypes: [
        { id: "at-1", code: "ALS", label: "ALS", isDefault: false },
        { id: "at-2", code: "RSI", label: "RSI", isDefault: false },
      ],
      _count: { actorTypes: 2 },
    });

    const detail = await controller.findOne("role-2");
    expect(detail.actorTypesCount).toBe(2);
    expect(detail.permissions.ComplianceRead).toBe(true);
    expect(detail.actorTypes).toHaveLength(2);

    findUnique.mockResolvedValueOnce({
      id: "role-orphan",
      code: "ORPHAN",
      label: "Sans ligne permissions",
      description: null,
      isSystem: false,
      permissions: null,
      actorTypes: [],
      _count: { actorTypes: 0 },
    });

    const fallbackDetail = await service.findOne("role-orphan");
    expect(fallbackDetail.permissions).toEqual(expectedMatrixPermissions);
  });

  it("traduit un rattachement concurrent refusé par la clé étrangère", async () => {
    deleteMany.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Foreign key constraint", {
        code: "P2003",
        clientVersion: "test",
      }),
    );
    const actorTypes = [{ id: "at-1", code: null, label: "Pilote" }];
    findUnique.mockResolvedValueOnce({ isSystem: false, actorTypes });
    await expect(controller.remove("role-1")).rejects.toMatchObject({
      response: { code: "ROLE_TYPE_IN_USE", params: { actorTypes } },
    });
  });

  it.each([
    new Error("Connexion interrompue"),
    new Prisma.PrismaClientKnownRequestError("Transaction conflict", {
      code: "P2034",
      clientVersion: "test",
    }),
  ])("remove propage l'erreur de suppression %s", async (error) => {
    deleteMany.mockRejectedValueOnce(error);

    await expect(service.remove("role-1")).rejects.toBe(error);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("findOne lève NotFoundException si le rôle n'existe pas", async () => {
    findUnique.mockResolvedValue(null);

    await expect(controller.findOne("missing")).rejects.toThrow(
      NotFoundException,
    );
  });

  it("create crée le rôle avec des permissions initialisées à false et normalise une description vide", async () => {
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({
      id: "role-new",
      code: "ARCHI",
      label: "Architecture",
      description: null,
      isSystem: false,
      permissions: expectedMatrixPermissions,
      actorTypes: [],
      _count: { actorTypes: 0 },
    });

    const created = await controller.create({
      code: "ARCHI",
      label: "Architecture",
      description: "   ",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          code: "ARCHI",
          label: "Architecture",
          description: null,
          permissions: { create: initialRolePermissions },
        },
      }),
    );
    expect(created).toEqual({
      id: "role-new",
      code: "ARCHI",
      label: "Architecture",
      description: null,
      isSystem: false,
      actorTypesCount: 0,
      permissions: expectedMatrixPermissions,
      actorTypes: [],
    });
  });

  it("create conserve une description renseignée", async () => {
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({
      id: "role-desc",
      code: "MOA",
      label: "Maîtrise d'ouvrage",
      description: "Pilotage métier",
      isSystem: false,
      permissions: expectedMatrixPermissions,
      actorTypes: [],
      _count: { actorTypes: 0 },
    });

    const created = await service.create({
      code: "MOA",
      label: "Maîtrise d'ouvrage",
      description: "  Pilotage métier  ",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ description: "Pilotage métier" }),
      }),
    );
    expect(created.description).toBe("Pilotage métier");
  });

  it("create rejette un code déjà existant (insensible à la casse) ou un conflit concurrent P2002, et relance les autres erreurs", async () => {
    findFirst.mockResolvedValueOnce({ id: "existing-id" });
    await expect(
      service.create({ code: "ssi", label: "Doublon" }),
    ).rejects.toThrow(ConflictException);

    findFirst.mockResolvedValueOnce(null);
    create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "6.19.3",
      }),
    );
    await expect(
      service.create({ code: "SSI", label: "Conflit concurrent" }),
    ).rejects.toThrow(ConflictException);

    findFirst.mockResolvedValueOnce(null);
    const unexpectedError = new Error("DB down");
    create.mockRejectedValueOnce(unexpectedError);
    await expect(
      service.create({ code: "ERR", label: "Erreur DB" }),
    ).rejects.toThrow(unexpectedError);
  });
});
