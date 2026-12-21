import type { Requestor } from "./entities/user.entity";

import { Test } from "@nestjs/testing";
import { Prisma, Roles } from "@prisma/client";
import { EmailService } from "src/email/email.service";
import { LoggerService } from "src/logger/logger.service";
import { NotificationService } from "src/notification/notification.service";
import { OrganizationMaiaReferencesService } from "src/organization-maia-references/organization-maia-references.service";
import { PrismaService } from "src/prisma/prisma.service";
import { MaiaUnavailableException } from "./errors/maia-unavailable.exception";
import { ScopedPermissionService } from "./scope-permission/scoped-permission.service";
import { UserPermissionLogService } from "./user-permission-log.service";
import { UserService } from "./user.service";
import {
  getFullNameFromMaia,
  getOrganizationPathFromMaia,
} from "./utils/maia.tools";

jest.mock("./utils/maia.tools");
jest.mock(
  "src/organization-maia-references/organization-maia-references.service",
  () => ({
    OrganizationMaiaReferencesService: jest.fn(),
  }),
);
jest.mock("src/email/email.service", () => ({ EmailService: jest.fn() }));
jest.mock("./user-permission-log.service", () => ({
  UserPermissionLogService: jest.fn(),
}));

describe("UserService — MAIA", () => {
  const lookup = jest.mocked(getOrganizationPathFromMaia);

  async function setup() {
    const user = {
      id: "new-user",
      email: "new@example.com",
      role: Roles.VISITOR,
      organization: null,
    };
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue(user),
        paginate: jest.fn().mockResolvedValue({ results: [], total: 0 }),

        findMany: jest.fn(),
        update: jest.fn(),
      },
    };
    const references = {
      findOrganizationByMaiaRef: jest.fn().mockResolvedValue({ id: "org-1" }),
    };
    const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const permissions = { log: jest.fn() };
    const module = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: PrismaService, useValue: prisma },
        { provide: UserPermissionLogService, useValue: permissions },
        { provide: OrganizationMaiaReferencesService, useValue: references },
        {
          provide: ScopedPermissionService,
          useValue: { assertCanBlock: jest.fn() },
        },
        { provide: LoggerService, useValue: logger },
        { provide: EmailService, useValue: {} },
        { provide: NotificationService, useValue: {} },
      ],
    }).compile();
    return {
      service: module.get(UserService),
      prisma,
      references,
      logger,
      permissions,
      user,
    };
  }

  beforeEach(() => jest.resetAllMocks());

  it("trie les utilisateurs par chemin d'organisation", async () => {
    const { service, prisma } = await setup();
    await service.findAll(
      { type: ["human"], sortBy: "organisation", order: "desc" },
      { id: "admin" } as Requestor,
    );
    expect(prisma.user.paginate).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { organization: { path: "desc" } } }),
    );
  });

  it("refuse les opérations sur un utilisateur disparu", async () => {
    const { service } = await setup();
    const admin = { id: "admin" } as Requestor;
    await expect(service.block("absent", admin)).rejects.toThrow(
      "User not found.",
    );
    await expect(service.unblock("absent", admin)).rejects.toThrow(
      "User not found.",
    );
    await expect(
      service.syncOrganizationFromMaia("absent", admin),
    ).rejects.toThrow("User not found.");
  });
  it("signale l'absence d'organisation MAIA sans modifier le profil", async () => {
    const { service, prisma, user } = await setup();
    prisma.user.findUnique.mockResolvedValue(user);
    lookup.mockResolvedValue(null);
    await expect(
      service.syncOrganizationFromMaia(user.id, { id: "admin" } as Requestor),
    ).rejects.toThrow("No organization was found in MAIA for this user.");
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
  it("réserve la synchronisation globale aux administrateurs sans périmètre et journalise l'échec asynchrone", async () => {
    const { service, logger } = await setup();
    const error = new Error("indisponible");
    const run = jest
      .spyOn(service, "syncOrganizationsFromMaia")
      .mockRejectedValue(error);
    expect(() =>
      service.startSyncOrganizationsFromMaiaInBackground({}, {
        scopeOrganization: { id: "org" },
      } as Requestor),
    ).toThrow(
      "Global synchronization from MAIA is restricted to administrators without a scope.",
    );
    expect(run).not.toHaveBeenCalled();
    expect(
      service.startSyncOrganizationsFromMaiaInBackground({}, {
        id: "admin",
      } as Requestor).status,
    ).toBe("queued");
    await Promise.resolve();
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining("synchronisation"),
      error,
    );
  });
  it("refuse une impersonation de soi-même, d'un robot ou d'un utilisateur bloqué", async () => {
    const { service, prisma } = await setup();
    const admin = { id: "admin", role: Roles.ADMIN } as Requestor;
    await expect(service.startImpersonation(admin, admin.id)).rejects.toThrow(
      "You cannot impersonate yourself.",
    );
    prisma.user.findUnique
      .mockResolvedValueOnce({ type: "bot" })
      .mockResolvedValueOnce({ isBlocked: true });
    await expect(service.startImpersonation(admin, "bot")).rejects.toThrow(
      "A service account cannot be impersonated.",
    );
    await expect(service.startImpersonation(admin, "blocked")).rejects.toThrow(
      "A blocked user cannot be impersonated.",
    );
  });

  it("récupère un acteur externe depuis MAIA sans créer de compte RefApp", async () => {
    const { service, prisma, references, permissions } = await setup();
    const email = "acteur.externe@finances.example.com";
    const organizationPath = "FINANCES/DIRECTION";
    const identity = {
      firstName: "Camille",
      lastName: "Externe",
      fullName: "Camille Externe",
    };
    lookup.mockResolvedValue(organizationPath);
    jest.mocked(getFullNameFromMaia).mockResolvedValue(identity);

    await expect(
      service.syncOrganizationFromMaiaByEmail(email),
    ).resolves.toEqual({
      organizationId: "org-1",
      organizationPath,
      ...identity,
    });

    expect(lookup).toHaveBeenCalledWith(email);
    expect(getFullNameFromMaia).toHaveBeenCalledWith(email);
    expect(references.findOrganizationByMaiaRef).toHaveBeenCalledWith(
      organizationPath,
    );
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(permissions.log).not.toHaveBeenCalled();
  });

  it.each(["network", "timeout", "http", "response", "configuration"] as const)(
    "crée un nouveau visiteur sans organisation malgré une panne %s",
    async (reason) => {
      const { service, prisma, logger, permissions, user } = await setup();
      lookup.mockRejectedValue(new MaiaUnavailableException(reason));
      await expect(
        service.findOrCreateByEmail("NEW@example.com"),
      ).resolves.toEqual(user);
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            email: "new@example.com",
            role: Roles.VISITOR,
          },
        }),
      );
      expect(permissions.log).toHaveBeenCalledWith(user);
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining(reason));
    },
  );

  it("conserve l'organisation quand MAIA répond", async () => {
    const { service, prisma, references } = await setup();
    lookup.mockResolvedValue("ORG/SERVICE");
    await service.createUser("new@example.com");
    expect(references.findOrganizationByMaiaRef).toHaveBeenCalledWith(
      "ORG/SERVICE",
    );
    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          email: "new@example.com",
          role: Roles.VISITOR,
          organizationId: "org-1",
        },
      }),
    );
  });

  it("ne consulte pas MAIA pour un utilisateur déjà connu", async () => {
    const { service, prisma, user } = await setup();
    prisma.user.findFirst.mockResolvedValue(user);
    await expect(service.findOrCreateByEmail(user.email)).resolves.toEqual(
      user,
    );
    expect(lookup).not.toHaveBeenCalled();
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  function prismaError(code: string, target?: string[]) {
    return new Prisma.PrismaClientKnownRequestError("Échec de création", {
      code,
      clientVersion: Prisma.prismaVersion.client,
      meta: { target },
    });
  }

  it("relit le profil créé en parallèle sans le journaliser une seconde fois", async () => {
    const { service, prisma, user, permissions } = await setup();
    prisma.user.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(user);
    prisma.user.create.mockRejectedValue(prismaError("P2002", ["email"]));
    await expect(service.findOrCreateByEmail("NEW@example.com")).resolves.toBe(
      user,
    );
    expect(prisma.user.findFirst).toHaveBeenLastCalledWith({
      where: { email: { equals: user.email, mode: "insensitive" } },
      include: {
        organization: true,
        followedApplications: true,
        scopeOrganization: true,
      },
    });
    expect(permissions.log).not.toHaveBeenCalled();
  });

  it("propage une erreur de journalisation même en cas de conflit", async () => {
    const { service, prisma, user, permissions } = await setup();
    const failure = prismaError("P2002", ["email"]);
    permissions.log.mockRejectedValue(failure);
    await expect(service.findOrCreateByEmail(user.email)).rejects.toBe(failure);
    expect(prisma.user.findFirst).toHaveBeenCalledTimes(1);
  });

  it.each([
    new Error("database unavailable"),
    prismaError("P2003", ["email"]),
    prismaError("P2002"),
    prismaError("P2002", ["id"]),
    prismaError("P2002", ["email", "id"]),
  ])(
    "propage les erreurs autres qu'un conflit sur l'e-mail seul (%#)",
    async (failure) => {
      const { service, prisma, user, permissions } = await setup();
      prisma.user.create.mockRejectedValue(failure);
      await expect(service.findOrCreateByEmail(user.email)).rejects.toBe(
        failure,
      );
      expect(prisma.user.findFirst).toHaveBeenCalledTimes(1);
      expect(permissions.log).not.toHaveBeenCalled();
    },
  );

  it("propage le conflit si le compte concurrent est introuvable", async () => {
    const { service, prisma, user, permissions } = await setup();
    const conflict = prismaError("P2002", ["email"]);
    prisma.user.create.mockRejectedValue(conflict);
    await expect(service.findOrCreateByEmail(user.email)).rejects.toBe(
      conflict,
    );
    expect(prisma.user.findFirst).toHaveBeenCalledTimes(2);
    expect(permissions.log).not.toHaveBeenCalled();
  });

  it("ne masque pas une erreur de création d'organisation", async () => {
    const { service, prisma, references } = await setup();
    lookup.mockResolvedValue("ORG/SERVICE");
    const failure = new Error("database unavailable");
    references.findOrganizationByMaiaRef.mockRejectedValue(failure);
    await expect(service.createUser("new@example.com")).rejects.toBe(failure);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it("poursuit le batch après une panne et décompte les résultats", async () => {
    const { service, prisma, logger } = await setup();
    prisma.user.findMany.mockResolvedValue([
      { id: "failed", email: "failed@example.com" },
      { id: "synced", email: "synced@example.com" },
      { id: "missing", email: "missing@example.com" },
    ]);
    lookup
      .mockRejectedValueOnce(new MaiaUnavailableException("network"))
      .mockResolvedValueOnce("ORG/SERVICE")
      .mockResolvedValueOnce(null);
    const summary = { processed: 3, synced: 1, notFound: 1, failed: 1 };
    await expect(service.syncOrganizationsFromMaia({})).resolves.toEqual(
      summary,
    );
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: null } }),
    );
    expect(prisma.user.update).toHaveBeenCalledTimes(1);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: "synced" },
      data: { organizationId: "org-1" },
    });
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining("failed"),
      expect.any(MaiaUnavailableException),
    );
    expect(logger.log).toHaveBeenCalledWith(
      expect.stringContaining(JSON.stringify(summary)),
    );
  });
});
