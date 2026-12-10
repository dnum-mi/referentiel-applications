import { NotificationType } from "@prisma/client";
import type { NotificationService } from "src/notification/notification.service";
import type { PrismaService } from "src/prisma/prisma.service";
import { MetadatasService } from "./metadatas.service";
import type { MetadataRepository } from "./infrastructure/metadata.repository";

function buildService(overrides?: {
  applicationFindUnique?: unknown;
  userFindUnique?: unknown;
}) {
  const create = jest.fn().mockResolvedValue({ id: "metadata-1" });
  const applicationFindUnique = jest.fn().mockResolvedValue(
    overrides?.applicationFindUnique ?? {
      label: "Portail Agent",
      subscribers: [{ id: "subscriber-1" }, { id: "author-1" }],
    },
  );
  const userFindUnique = jest
    .fn()
    .mockResolvedValue(
      overrides?.userFindUnique ?? { email: "author@example.com" },
    );
  const createForUsers = jest.fn().mockResolvedValue(undefined);

  const prisma = {
    application: { findUnique: applicationFindUnique },
    user: { findUnique: userFindUnique },
  } as unknown as PrismaService;

  const metadataRepository = { create } as unknown as MetadataRepository;
  const notificationService = {
    createForUsers,
  } as unknown as NotificationService;

  const service = new MetadatasService(
    prisma,
    metadataRepository,
    notificationService,
  );

  return {
    service,
    create,
    applicationFindUnique,
    userFindUnique,
    createForUsers,
  };
}

describe("MetadatasService.createMetadata — notification des abonnés (#2280)", () => {
  it("notifie en temps réel les abonnés d'une application lors d'une mise à jour, avec le détail des champs modifiés", async () => {
    const { service, createForUsers } = buildService();

    await service.createMetadata({
      applicationId: "app-1",
      createdById: "author-1",
      title: "des informations générales",
      type: "update",
      fields: { label: "libellé" },
      oldData: { label: "Ancien nom" },
      newData: { label: "Nouveau nom" },
    });

    expect(createForUsers).toHaveBeenCalledWith(
      ["subscriber-1"],
      NotificationType.application_followed_changed,
      "Modification des informations générales (libellé) sur Portail Agent par author@example.com.",
      { link: "/applications/app-1", applicationId: "app-1" },
    );
  });

  it("exclut l'auteur du changement de la liste des destinataires", async () => {
    const { service, createForUsers } = buildService({
      applicationFindUnique: {
        label: "Portail Agent",
        subscribers: [{ id: "author-1" }],
      },
    });

    await service.createMetadata({
      applicationId: "app-1",
      createdById: "author-1",
      title: "des informations générales",
      type: "update",
      fields: { label: "libellé" },
      oldData: { label: "Ancien nom" },
      newData: { label: "Nouveau nom" },
    });

    expect(createForUsers).not.toHaveBeenCalled();
  });

  it("ne notifie personne quand la métadonnée n'a pas d'applicationId", async () => {
    const { service, create, createForUsers } = buildService();

    await service.createMetadata({
      createdById: "author-1",
      title: "un signalement global",
      type: "add",
    });

    expect(create).toHaveBeenCalled();
    expect(createForUsers).not.toHaveBeenCalled();
  });

  it("conserve la trace d'un export sans alerter les abonnés d'un changement", async () => {
    const { service, create, createForUsers } = buildService();

    await service.createMetadata({
      applicationId: "app-1",
      createdById: "author-1",
      title: "de la fiche produit en PowerPoint",
      type: "export",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ applicationId: "app-1", action: "export" }),
    );
    expect(createForUsers).not.toHaveBeenCalled();
  });

  it("ne crée ni métadonnée ni notification quand la mise à jour ne change rien", async () => {
    const { service, create, createForUsers } = buildService();

    const result = await service.createMetadata({
      applicationId: "app-1",
      createdById: "author-1",
      title: "des informations générales",
      type: "update",
      fields: { label: "libellé" },
      oldData: { label: "Même nom" },
      newData: { label: "Même nom" },
    });

    expect(result).toBeNull();
    expect(create).not.toHaveBeenCalled();
    expect(createForUsers).not.toHaveBeenCalled();
  });
});
it("conserve la trace structurée si l'envoi de notification échoue", async () => {
  const { service, create, createForUsers } = buildService();
  createForUsers.mockRejectedValue(new Error("indisponible"));
  await expect(
    service.createMetadata({
      applicationId: "a",
      createdById: "u",
      title: "options",
      fields: { options: "Options" },
      oldData: { options: [] },
      newData: { options: [{ actif: true }] },
    }),
  ).resolves.toEqual({ id: "metadata-1" });
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({
      description: expect.stringContaining('{"Options":[{"actif":"Oui"}]}'),
    }),
  );
});

it.each([
  { oldData: undefined, newData: { label: null }, writes: 1 },
  { oldData: { label: null }, newData: undefined, writes: 0 },
])(
  "tolère une extrémité absente de l'historique %j",
  async ({ oldData, newData, writes }) => {
    const { service, create } = buildService();
    await service.createMetadata({
      createdById: "u",
      title: "données",
      type: "update",
      fields: { label: "libellé" },
      oldData,
      newData,
    });
    expect(create).toHaveBeenCalledTimes(writes);
  },
);

it("n'émet pas de notification pour une application supprimée entre-temps", async () => {
  const { service, applicationFindUnique, createForUsers } = buildService();
  applicationFindUnique.mockResolvedValue(null);
  await service.createMetadata({
    createdById: "u",
    applicationId: "deleted",
    title: "données",
    type: "add",
  });
  expect(createForUsers).not.toHaveBeenCalled();
});

it("notifie les abonnés de la création d'une relation quand la liste des champs est omise", async () => {
  const { service, createForUsers } = buildService();
  await service.notifyFollowedApplicationSubscribers(
    "app-1",
    "author-1",
    "Création de la relation avec Annuaire",
  );
  expect(createForUsers).toHaveBeenCalledWith(
    ["subscriber-1"],
    NotificationType.application_followed_changed,
    "Création de la relation avec Annuaire sur Portail Agent par author@example.com.",
    { link: "/applications/app-1", applicationId: "app-1" },
  );
});

it("produit une notification d'ajout sans champs ni auteur résolu", async () => {
  const { service, userFindUnique, createForUsers } = buildService();
  userFindUnique.mockResolvedValue(null);
  await service.createMetadata({
    applicationId: "app",
    title: "données",
    createdById: "unknown",
    type: "add",
  });
  expect(createForUsers).toHaveBeenCalledWith(
    expect.any(Array),
    NotificationType.application_followed_changed,
    "Création données sur Portail Agent.",
    expect.any(Object),
  );
});

it("préserve les valeurs nulles imbriquées dans une modification structurée", async () => {
  const { service, create } = buildService();
  await service.createMetadata({
    createdById: "u",
    title: "options",
    fields: { options: "Options" },
    oldData: { options: [] },
    newData: { options: [null] },
  });
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ description: expect.stringContaining("[null]") }),
  );
});

it("traduit les champs de type et d’homologation et conserve le texte saisi", async () => {
  const { service, create } = buildService();
  await service.createMetadata({
    createdById: "u",
    title: "données",
    fields: { type: "Type", homologation_status: "Homologation", label: "Nom" },
    oldData: {
      type: "business",
      homologation_status: "non_realisee",
      label: "",
    },
    newData: {
      type: "core_service",
      homologation_status: "en_cours",
      label: "business",
    },
  });
  const description = create.mock.calls[0][0].description;
  expect(description).toContain(
    '"Type":"Application métier","Homologation":"Non réalisée"',
  );
  expect(description).toContain(
    '"Type":"Service socle","Homologation":"En cours d\'homologation","Nom":"business"',
  );
});
