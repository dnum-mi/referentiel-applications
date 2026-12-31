import { BadRequestException, ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "src/prisma/prisma.service";
import { ActorTypeService } from "./actorType.service";
import { AppPermsDto } from "./dto/app-perms-matrix.dto";

describe("ActorTypeService — erreurs de création avec un rôle", () => {
  const data = {
    code: "RSSI",
    label: "Responsable SSI",
    description: "Rôle sécurité",
    roleTypeId: "role-ssi",
  };

  function serviceRejectingCreate(error: Error) {
    return new ActorTypeService({
      $transaction: (work) =>
        work({ actorType: { create: jest.fn().mockRejectedValue(error) } }),
    } as unknown as PrismaService);
  }

  it.each(["P2025", "P2003"])(
    "renvoie une erreur métier si le rôle disparaît avant son rattachement (%s)",
    async (code) => {
      const error = new Prisma.PrismaClientKnownRequestError(
        "Related role type no longer exists",
        { code, clientVersion: Prisma.prismaVersion.client },
      );

      await expect(
        serviceRejectingCreate(error).createWithRole(data, "admin"),
      ).rejects.toThrow(BadRequestException);
      await expect(
        serviceRejectingCreate(error).createWithRole(data, "admin"),
      ).rejects.toMatchObject({
        response: {
          code: "ROLE_TYPE_NOT_FOUND",
        },
      });
    },
  );

  it.each([
    new Error("Database unavailable"),
    new Prisma.PrismaClientKnownRequestError("Duplicate actor type", {
      code: "P2002",
      clientVersion: Prisma.prismaVersion.client,
    }),
  ])("préserve les autres erreurs de création (%s)", async (error) => {
    await expect(
      serviceRejectingCreate(error).createWithRole(data, "admin"),
    ).rejects.toBe(error);
  });
});

describe("ActorTypeService — suppression concurrente", () => {
  function restrictionError(
    constraint = "Actor_actorTypeId_fkey",
    code = "23001",
  ) {
    const message = `update or delete on table "ActorType" violates RESTRICT setting of foreign key constraint "${constraint}" on table "Actor"`;
    return new Prisma.PrismaClientUnknownRequestError(
      `ConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "${code}", message: ${JSON.stringify(message)}, severity: "ERROR" }), transient: false })`,
      { clientVersion: Prisma.prismaVersion.client },
    );
  }

  function serviceRejectingDelete(error: Error) {
    const prisma = {
      $queryRaw: jest.fn(),
      actorType: {
        findUnique: jest.fn().mockResolvedValue({
          id: "actor-type",
          label: "Type temporaire",
          isDefault: false,
          _count: { actors: 0 },
        }),
        delete: jest.fn().mockRejectedValue(error),
      },
      $transaction: (work) => work(prisma),
    };
    return new ActorTypeService(prisma as unknown as PrismaService);
  }

  it("renvoie 409 quand la clé étrangère refuse la suppression après le contrôle", async () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      "Foreign key constraint violated",
      { code: "P2003", clientVersion: Prisma.prismaVersion.client },
    );

    await expect(
      serviceRejectingDelete(error).delete("actor-type", { userId: "admin" }),
    ).rejects.toThrow(ConflictException);
  });

  it("renvoie aussi 409 pour le refus RESTRICT de PostgreSQL 18 non normalisé par Prisma", async () => {
    await expect(
      serviceRejectingDelete(restrictionError()).delete("actor-type", {
        userId: "admin",
      }),
    ).rejects.toThrow(ConflictException);
  });

  it.each([
    new Error("Database unavailable"),
    new Prisma.PrismaClientKnownRequestError("Record disappeared", {
      code: "P2025",
      clientVersion: Prisma.prismaVersion.client,
    }),
    restrictionError("Another_actorTypeId_fkey"),
    restrictionError("Actor_actorTypeId_fkey_other"),
    restrictionError("Actor_actorTypeId_fkey", "23505"),
    new Prisma.PrismaClientUnknownRequestError("Database unavailable", {
      clientVersion: Prisma.prismaVersion.client,
    }),
    new Error(restrictionError().message),
  ])(
    "ne transforme pas une autre erreur de suppression (%s)",
    async (error) => {
      await expect(
        serviceRejectingDelete(error).delete("actor-type", { userId: "admin" }),
      ).rejects.toBe(error);
    },
  );
});

describe("ActorTypeService — historique des permissions", () => {
  function permissions(actorTypeId: string): AppPermsDto {
    return {
      actorTypeId,
      AppRead: false,
      AppWrite: false,
      ActorRead: false,
      ActorWrite: false,
      ComplianceRead: false,
      ComplianceWrite: false,
      HostingRead: false,
      HostingWrite: false,
      MetadataRead: false,
      DataRead: false,
      DataWrite: false,
      TechnologyRead: false,
      TechnologyWrite: false,
      RelationRead: false,
      RelationWrite: false,
      LinkRead: false,
      LinkWrite: false,
      ReportRead: false,
      ReportPost: false,
      ReportManage: false,
    };
  }

  function setup() {
    const appPermissions = {
      findMany: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    };
    const actorType = { findMany: jest.fn().mockResolvedValue([]) };
    const metadata = { create: jest.fn(), findMany: jest.fn() };
    const transaction = jest.fn(async (work) =>
      work({ appPermissions, actorType, metadata }),
    );
    const service = new ActorTypeService({
      appPermissions,
      actorType,
      metadata,
      $transaction: transaction,
    } as never);
    const getMatrix = jest.spyOn(service, "getPermsMatrix");
    return {
      service,
      getMatrix,
      actorType,
      appPermissions,
      metadata,
      transaction,
    };
  }

  it("omet les anciens types sans rôle ni matrice et utilise les droits du rôle même sans ligne locale", async () => {
    const row = permissions("local");
    const { actorTypeId: _id, ...flags } = row;
    const service = new ActorTypeService({
      actorType: {
        findMany: async () => [
          { id: "absent", roleType: null, appPermissions: [] },
          { id: "local", roleType: null, appPermissions: [row] },
          {
            id: "vide",
            roleType: { permissions: null },
            appPermissions: [row],
          },
          {
            id: "lié",
            roleType: { permissions: { ...flags, ComplianceWrite: true } },
            appPermissions: [],
          },
        ],
      },
    } as never);
    expect(await service.getPermsMatrix()).toEqual([
      row,
      permissions("vide"),
      { ...permissions("lié"), ComplianceWrite: true },
    ]);
  });

  it("journalise les droits accordés et retirés, avec repli sur l'identifiant du type", async () => {
    const { service, getMatrix, metadata, transaction } = setup();
    const old = { ...permissions("known"), AppRead: true };
    const updated = { ...permissions("known"), AppWrite: true };
    const newlyCreated = permissions("new");
    getMatrix
      .mockResolvedValueOnce([old])
      .mockResolvedValue([updated, newlyCreated]);

    await expect(
      service.updatePermsMatrix([updated, newlyCreated], "admin"),
    ).resolves.toEqual([updated, newlyCreated]);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(metadata.create).toHaveBeenCalledWith({
      data: {
        createdById: "admin",
        action: "update",
        permissionAudit: expect.objectContaining({
          operation: "actorPermissions",
        }),
        description: expect.stringContaining("<b>Type d'acteur known :</b>"),
      },
    });
    const description = metadata.create.mock.calls[0][0].data
      .description as string;
    expect(description).toContain("Informations - Lecture: Oui → Non");
    expect(description).toContain("Informations - Écriture: Non → Oui");
    expect(description).not.toContain("Type d'acteur new");
  });

  it("arrête les mises à jour de la matrice au premier échec sans écrire d’historique", async () => {
    const { service, getMatrix, appPermissions, metadata } = setup();
    const rows = ["a", "b", "c"].map(permissions);
    getMatrix.mockResolvedValue(rows);
    const error = new Error("Échec de la deuxième écriture");
    appPermissions.update
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(error);

    await expect(
      service.updatePermsMatrix(
        rows.map((row) => ({ ...row, ActorRead: true })),
        "admin",
      ),
    ).rejects.toBe(error);

    expect(
      appPermissions.update.mock.calls.map(([args]) => args.where.actorTypeId),
    ).toEqual(["a", "b"]);
    expect(metadata.create).not.toHaveBeenCalled();
  });

  it("conserve le code fonctionnel du type quand il existe", async () => {
    const { service, getMatrix, actorType, metadata } = setup();
    const row = permissions("referent");
    actorType.findMany.mockResolvedValue([
      { id: "referent", label: "Référent", code: "REF" },
    ]);
    getMatrix.mockResolvedValue([row]);
    await service.updatePermsMatrix([{ ...row, ActorRead: true }], "admin");
    expect(
      metadata.create.mock.calls[0][0].data.permissionAudit.objects,
    ).toEqual([
      {
        id: "referent",
        label: "Référent",
        code: "REF",
        changes: [
          {
            field: "ActorRead",
            label: "Acteurs - Lecture",
            before: false,
            after: true,
          },
        ],
      },
    ]);
  });

  it("n'écrit pas d'historique si la dernière valeur soumise est inchangée", async () => {
    const { service, getMatrix, actorType, metadata } = setup();
    const row = permissions("known");
    getMatrix.mockResolvedValue([row]);
    actorType.findMany.mockResolvedValue([{ id: "known", label: "Lecteur" }]);
    await service.updatePermsMatrix(
      [{ ...row, ActorRead: true }, row],
      "admin",
    );
    expect(metadata.create).not.toHaveBeenCalled();
  });

  it("relit les modifications de rôle historiques malgré les descriptions incomplètes", async () => {
    const { service, metadata } = setup();
    const prefix = '{"entity":"RoleType",';
    const old = {
      id: "r",
      code: "C",
      before: { label: "A", description: null },
      after: { label: "&lt;b&gt;&amp;", description: "Texte" },
    };
    const descriptions = [
      JSON.stringify({ entity: "RoleType", ...old }),
      prefix,
      ...[
        { id: 1 },
        { code: null },
        { before: null },
        { after: { label: "A", description: 2 } },
      ].map((patch) =>
        JSON.stringify({ entity: "RoleType", ...old, ...patch }),
      ),
    ];
    metadata.findMany.mockResolvedValue(
      descriptions.map((description) => ({ description })),
    );
    const rows = await service.getPermsMatrixHistory();
    expect(rows[0].details).toMatchObject({
      operation: "roleUpdated",
      objects: [
        {
          id: "r",
          code: "C",
          label: "<b>&",
          changes: [
            { before: "A", after: "<b>&" },
            { before: null, after: "Texte" },
          ],
        },
      ],
    });
    expect(rows.slice(1).every((row) => row.details === undefined)).toBe(true);
  });

  it("tolère une ancienne entrée sans description ou sans auteur", async () => {
    const { service, metadata } = setup();
    const createdAt = new Date("2026-01-01");
    metadata.findMany.mockResolvedValue([
      { id: "legacy", createdAt, description: null, createdBy: null },
    ]);
    await expect(service.getPermsMatrixHistory()).resolves.toEqual([
      { id: "legacy", createdAt, description: "", changedByEmail: null },
    ]);
  });
});
