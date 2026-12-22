import { Permission, Roles, UserType } from "@prisma/client";
import { CheckPermissions } from "src/common/service/check-permissions.service";
import { QueryBuilderGroupActor } from "src/common/service/prisma-query-builder.service";
import { principalToPermissions } from "src/permissions/role-to-permissions";
import { PrismaService } from "src/prisma/prisma.service";
import { PermissionDiagnosticService } from "./permission-diagnostic.service";

describe("PermissionDiagnosticService", () => {
  const prisma = {
    user: { findUnique: jest.fn() },
    application: { findUnique: jest.fn() },
    actor: { findMany: jest.fn() },
    actorType: { findFirst: jest.fn() },
    $queryRaw: jest.fn(),
  };
  const checker = {
    projectedRolePermissions: jest.fn(),
    effectivePermissions: jest.fn(),
  };
  const service = new PermissionDiagnosticService(
    prisma as unknown as PrismaService,
    checker as unknown as CheckPermissions,
    new QueryBuilderGroupActor(),
  );
  const target = {
    id: "user",
    email: "user@example.test",
    role: Roles.VISITOR,
    type: UserType.human,
    additionalPermissions: [],
    isBlocked: false,
    organization: null,
    scopeOrganization: null,
  };
  const type = {
    id: "type",
    code: null,
    label: "Lecteur",
    roleTypeId: null,
    roleType: null,
    appPermissions: [{ ComplianceRead: true }],
  };
  const role = {
    id: "role",
    code: "SSI",
    label: "Sécurité",
    permissions: { ComplianceRead: true },
  };
  const effective = (...permissions: Permission[]) =>
    checker.effectivePermissions.mockResolvedValue(
      new Set([...principalToPermissions(target), ...permissions]),
    );

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.user.findUnique.mockResolvedValue(target);
    prisma.application.findUnique.mockResolvedValue({
      id: "app",
      label: "Application",
    });
    prisma.actor.findMany.mockResolvedValue([]);
    prisma.actorType.findFirst.mockResolvedValue(null);
    checker.projectedRolePermissions.mockResolvedValue([]);
    effective();
  });
  const sources = async () =>
    (await service.inspect("user", "app")).permissions.find(
      (row) => row.permission === Permission.ComplianceRead,
    )!.sources;

  it("renvoie chaque permission une fois dans l’ordre des codes, sensible à la casse", async () => {
    const { permissions } = await service.inspect("user", "app");
    const codes = permissions.map(({ permission }) => permission);
    expect(new Set(codes)).toEqual(new Set(Object.values(Permission)));
    for (let index = 1; index < codes.length; index++) {
      expect(codes[index - 1] < codes[index]).toBe(true);
    }
    expect(codes.indexOf(Permission.MDITList)).toBeLessThan(
      codes.indexOf(Permission.MditCampaignManage),
    );
  });

  it("décrit l'absence de type par défaut sans inventer de source", async () => {
    expect(await sources()).toEqual([]);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "explique le type par défaut, avec un rôle=%s",
    async (hasRole) => {
      prisma.actorType.findFirst.mockResolvedValue({
        ...type,
        roleTypeId: hasRole ? role.id : null,
        roleType: hasRole ? role : null,
      });
      effective(Permission.ComplianceRead);
      const data = await service.inspect("user", "app");
      expect(data.defaultActorType).toEqual({
        id: type.id,
        code: null,
        label: type.label,
        role: hasRole
          ? { id: role.id, code: role.code, label: role.label }
          : null,
      });
      expect(
        data.permissions.find(
          (row) => row.permission === Permission.ComplianceRead,
        )?.sources,
      ).toEqual([
        expect.objectContaining({
          kind: hasRole ? "default-role" : "default-actor-type",
          label: hasRole
            ? "Type par défaut : Lecteur — rôle Sécurité (SSI)"
            : "Type par défaut : Lecteur — matrice historique",
          actorTypeId: type.id,
        }),
      ]);
    },
  );

  it.each([false, true])(
    "explique la matrice historique d'une affectation de groupe=%s",
    async (isGroup) => {
      prisma.actor.findMany.mockResolvedValue([
        { id: "actor", isGroup, actorType: type, organization: null },
      ]);
      effective(Permission.ComplianceRead);
      expect(await sources()).toEqual([
        expect.objectContaining({
          kind: "legacy-actor-type",
          actorId: "actor",
          label: isGroup
            ? "Affectation de groupe : Lecteur — matrice historique"
            : "Affectation individuelle : Lecteur — matrice historique",
        }),
      ]);
      expect(prisma.actorType.findFirst).not.toHaveBeenCalled();
    },
  );

  it("conserve une affectation sans type et n'applique pas les droits par défaut", async () => {
    prisma.actor.findMany.mockResolvedValue([
      { id: "untyped", isGroup: false, organization: null, actorType: null },
    ]);
    expect((await service.inspect("user", "app")).assignments).toEqual([
      {
        id: "untyped",
        kind: "individual",
        organizationPath: null,
        actorType: null,
      },
    ]);
    expect(prisma.actorType.findFirst).not.toHaveBeenCalled();
  });

  it("décrit une projection de rôle sans périmètre et ignore les acteurs du compte machine", async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...target,
      type: UserType.bot,
      organization: { path: "/MI" },
    });
    checker.projectedRolePermissions.mockResolvedValue([
      Permission.ComplianceRead,
    ]);
    effective(Permission.ComplianceRead);
    expect(await sources()).toEqual([
      {
        kind: "role-projection",
        label: expect.stringContaining("Projection du rôle"),
      },
    ]);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(prisma.actor.findMany).not.toHaveBeenCalled();
    expect(prisma.actorType.findFirst).not.toHaveBeenCalled();
  });

  it.each([
    new Set<Permission>(),
    new Set([
      ...principalToPermissions(target).slice(1),
      Permission.GlobalAdminManage,
    ]),
  ])(
    "refuse une divergence avec le moteur, même de taille identique",
    async (permissions) => {
      checker.effectivePermissions.mockResolvedValue(permissions);
      await expect(service.inspect("user", "app")).rejects.toMatchObject({
        response: { code: "PERMISSIONS_CHANGED" },
        status: 409,
      });
    },
  );

  it.each(["user", "application"] as const)(
    "ne révèle rien si la ressource %s manque",
    async (resource) => {
      prisma[resource].findUnique.mockResolvedValue(null);
      await expect(service.inspect("user", "app")).rejects.toMatchObject({
        status: 404,
      });
      expect(checker.effectivePermissions).not.toHaveBeenCalled();
    },
  );
});
