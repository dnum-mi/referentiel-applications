import { Logger } from "@nestjs/common";
import { Requestor } from "../user/entities/user.entity";
import {
  getFullNameFromMaia,
  getOrganizationPathFromMaia,
} from "../user/utils/maia.tools";
import { ActorController } from "./actor.controller";
import { ActorService } from "./actor.service";
import { actorMap } from "./map/actor.map";

jest.mock("../user/utils/maia.tools");

const admin = { id: "admin" } as Requestor;
function setup() {
  const row = {
    id: "actor",
    applicationId: "app",
    actorType: { code: "MOA" },
    email: "a@example.org",
  };
  const actor = {
    count: jest.fn().mockResolvedValue(3),
    paginate: jest.fn(),
    findMany: jest.fn(),
    findUnique: jest.fn().mockResolvedValue(row),
    update: jest.fn().mockResolvedValue(row),
    delete: jest.fn(),
    create: jest.fn(),
  };
  const organization = { findFirst: jest.fn(), create: jest.fn() };
  const user = { findUnique: jest.fn() };
  const application = {
    updateApplicationQuality: jest.fn(),
    recordQualityCampaignActions: jest.fn(),
    getApplicationById: jest.fn(),
  };
  const email = {
    sendActorAddedNotification: jest.fn(),
    sendActorModifiedNotification: jest.fn(),
  };
  const notification = { create: jest.fn() };
  const references = { findOrganizationByMaiaRef: jest.fn() };
  const service = new ActorService(
    application as never,
    undefined,
    email as never,
    notification as never,
    { actor, organization, user } as never,
    references as never,
  );
  return {
    row,
    actor,
    organization,
    user,
    application,
    email,
    notification,
    references,
    service,
    controller: new ActorController(service),
  };
}
describe("Administration des acteurs", () => {
  afterEach(() => jest.restoreAllMocks());
  it("renvoie le nombre total d’acteurs", async () => {
    await expect(setup().controller.countAllActors(admin)).resolves.toBe(3);
  });
  it("refuse de lire ou supprimer l'acteur depuis une autre application", async () => {
    const { service, row, actor } = setup();
    await expect(service.findOne(row.id, "another-app")).rejects.toThrow(
      "Actor not found.",
    );
    await expect(
      service.delete(row.id, "another-app", admin.id),
    ).rejects.toThrow("Actor not found.");
    expect(actor.delete).not.toHaveBeenCalled();
  });
  it("liste les acteurs sans filtre et trie par ordre croissant par défaut", async () => {
    const { actor, service } = setup();
    actor.paginate.mockResolvedValue({ results: [], total: 0 });
    await expect(service.findAll()).resolves.toEqual({ results: [], total: 0 });
    expect(actor.paginate).toHaveBeenLastCalledWith({
      where: {},
      page: undefined,
      pageSize: undefined,
    });
    await service.findAllGlobal({ sortBy: "email" }, admin);
    expect(actor.paginate).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: { email: "asc" } }),
    );
  });

  it.each(["org-2", null])(
    "conserve ou retire explicitement l'organisation %p",
    async (organizationId) => {
      const { service, row } = setup();
      const group = {
        ...row,
        isGroup: true,
        email: null,
        organization: { path: "ORG" },
      };
      const base = service["baseService"];
      jest.spyOn(base, "findOne").mockResolvedValue(group as never);
      const create = jest
        .spyOn(base, "create")
        .mockResolvedValue(group as never);
      const update = jest
        .spyOn(base, "update")
        .mockResolvedValue(group as never);
      const remove = jest
        .spyOn(base, "delete")
        .mockResolvedValue(group as never);

      await service.create(
        { isGroup: true, actorTypeId: "type" },
        row.applicationId,
        admin.id,
      );
      expect(create.mock.calls[0][1].metadata.getColumn(group as never)).toBe(
        "groupe ORG",
      );
      const contact = {
        ...row,
        actorType: { code: "OWNER", label: "Responsable" },
      };
      expect(create.mock.calls[0][1].metadata.getColumn(contact as never)).toBe(
        "Responsable : a@example.org",
      );
      await service.update(
        row.id,
        { organizationId },
        row.applicationId,
        admin.id,
      );
      expect(update.mock.calls[0][1]).toEqual({ organizationId });
      expect(update.mock.calls[0][2].metadata.getColumn(group as never)).toBe(
        "groupe d'acteur ORG",
      );
      expect(
        update.mock.calls[0][2].metadata.getColumn({
          ...row,
          actorType: null,
        } as never),
      ).toBe("");
      await service.delete(row.id, row.applicationId, admin.id);
      expect(remove.mock.calls[0][1].metadata.getColumn(group as never)).toBe(
        "groupe d'acteur ORG",
      );
      expect(
        remove.mock.calls[0][1].metadata.getColumn({
          ...row,
          email: null,
          actorType: null,
        } as never),
      ).toBe("");
    },
  );

  it("n'invente aucun rattachement quand les identifiants sont absents", () => {
    expect(actorMap({ isGroup: false, actorTypeId: "" }).data).toEqual({
      isGroup: false,
      actorTypeId: "",
      organization: undefined,
      application: undefined,
      actorType: undefined,
    });
  });
  it.each([
    ["application", { application: { label: "desc" } }],
    ["organization", { organization: { path: "desc" } }],
    ["email", { email: "desc" }],
  ] as const)(
    "trie par %s et recherche l'application et les coordonnées",
    async (sortBy, orderBy) => {
      const { actor, service } = setup();
      await service.findAllGlobal(
        { sortBy, order: "desc", search: "bureau" },
        admin,
      );
      expect(actor.paginate).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy,
          where: {
            OR: expect.arrayContaining([
              {
                application: {
                  label: { contains: "bureau", mode: "insensitive" },
                },
              },
            ]),
          },
        }),
      );
    },
  );
  it("limite les opérations groupées aux applications sélectionnées", async () => {
    const { actor, row, service } = setup();
    actor.findMany.mockResolvedValue([row]);
    await expect(
      service.updateAllByEmail(
        row.email,
        { isGroup: true, firstname: "ancien" },
        admin,
        ["app"],
      ),
    ).resolves.toEqual({ count: 1 });
    expect(actor.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "actor" },
        data: { isGroup: true, firstname: "", lastname: "" },
      }),
    );
    await expect(
      service.deleteAllByEmail(row.email, admin, ["app"]),
    ).resolves.toEqual({ count: 1 });
    for (const [query] of actor.findMany.mock.calls)
      expect(query.where.applicationId).toEqual({ in: ["app"] });
    await service.deleteGlobal(row.id, admin);
    expect(actor.delete).toHaveBeenCalledTimes(2);
    actor.findMany.mockResolvedValue([
      { application: null },
      { application: { id: "a", label: "Alpha", quality: 10 } },
    ]);
    await expect(
      service.findApplicationsByEmail(row.email, admin),
    ).resolves.toEqual([{ id: "a", label: "Alpha" }]);
  });
  it("rapproche les acteurs MAIA en privilégiant la référence, puis le chemin existant", async () => {
    const { actor, organization, references, service } = setup();
    const ids = ["indisponible", "reference", "existante", "nouvelle"];
    actor.findMany.mockResolvedValue(
      ids.map((id) => ({ id, email: id + "@example.org" })),
    );
    jest
      .mocked(getOrganizationPathFromMaia)
      .mockRejectedValueOnce(new Error("timeout"))
      .mockImplementation(async (email) => "/" + email.split("@")[0]);
    jest.mocked(getFullNameFromMaia).mockResolvedValue({
      firstName: "Anne",
      lastName: "Martin",
      fullName: "Anne Martin",
    });
    references.findOrganizationByMaiaRef.mockResolvedValueOnce({
      id: "mapped",
    });
    organization.findFirst
      .mockResolvedValueOnce({ id: "known" })
      .mockResolvedValueOnce(null);
    organization.create.mockResolvedValue({ id: "created" });
    const warn = jest.spyOn(Logger, "warn").mockImplementation(() => {});
    await service.syncAllActorsFromMaia();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("timeout"));
    expect(actor.update.mock.calls.map(([q]) => [q.where.id, q.data])).toEqual(
      ["mapped", "known", "created"].map((id, i) => [
        ids[i + 1],
        {
          firstname: "Anne",
          lastname: "Martin",
          organization: { connect: { id } },
        },
      ]),
    );
    expect(organization.create).toHaveBeenCalledWith({
      data: { path: "/nouvelle" },
      select: { id: true },
    });
    const sync = jest
      .spyOn(service, "syncAllActorsFromMaia")
      .mockResolvedValue();
    expect(new ActorController(service).syncFromMaia().status).toBe("queued");
    expect(sync).toHaveBeenCalledTimes(1);
  });
  it.each([
    [new TypeError("lecture impossible"), "TypeError"],
    ["lecture impossible", "string"],
  ] as const)(
    "signale un échec de lecture initiale sans bloquer le lancement MAIA (%s)",
    async (error, cause) => {
      const { service, actor } = setup();
      const log = jest.spyOn(Logger, "error").mockImplementation();
      try {
        actor.findMany.mockRejectedValueOnce(error);
        expect(service.startSyncActorsFromMaiaInBackground().status).toBe(
          "queued",
        );
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(log).toHaveBeenCalledWith(
          `Échec du traitement de synchronisation MAIA des acteurs (${cause}).`,
          ActorService.name,
        );
        expect(actor.update).not.toHaveBeenCalled();
      } finally {
        log.mockRestore();
      }
    },
  );
  it("gère un contact sans adresse et envoie même si le nom de l'application est indisponible", async () => {
    const { service, row, actor, application, email, user } = setup();
    actor.create
      .mockResolvedValueOnce({ ...row, email: null })
      .mockResolvedValueOnce(row);
    const data = {
      isGroup: false,
      actorTypeId: "type",
      applicationId: "app",
      organizationId: "org",
    };
    expect(actorMap(data).data).toMatchObject({
      organization: { connect: { id: "org" } },
      application: { connect: { id: "app" } },
      actorType: { connect: { id: "type" } },
    });
    await service.create(data, "app", admin.id);
    expect(user.findUnique).not.toHaveBeenCalled();
    application.getApplicationById.mockRejectedValue(new Error("indisponible"));
    await service.create({ ...data, email: row.email }, "app", admin.id);
    expect(email.sendActorAddedNotification).toHaveBeenCalledWith(
      row.email,
      row.email,
      undefined,
    );
  });

  it("laisse les coordonnées inchangées si MAIA ne les renseigne pas et isole les rejets non Error", async () => {
    const { service, actor } = setup();
    actor.findMany.mockResolvedValue([
      { id: "missing", email: "missing@example.org" },
      { id: "failed", email: "failed@example.org" },
    ]);
    jest
      .mocked(getOrganizationPathFromMaia)
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce("service indisponible");
    jest
      .mocked(getFullNameFromMaia)
      .mockResolvedValue({ firstName: "", lastName: "", fullName: "" });
    const warn = jest.spyOn(Logger, "warn").mockImplementation();
    await service.syncAllActorsFromMaia();
    expect(actor.update).toHaveBeenCalledTimes(1);
    expect(actor.update).toHaveBeenCalledWith({
      where: { id: "missing" },
      data: {},
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("service indisponible"),
    );
  });

  it.each(["created", "updated"] as const)(
    "notifie un acteur %s sans application rattachée",
    async (event) => {
      const { service, user, application, email, notification } = setup();
      user.findUnique.mockResolvedValue({
        id: "user",
        emailNotificationsEnabled: true,
      });
      await service["sendActorNotificationIfEnabled"](
        {
          email: "actor@example.org",
          firstname: "",
          lastname: "",
          applicationId: null,
        },
        event,
      );
      expect(application.getApplicationById).not.toHaveBeenCalled();
      expect(
        event === "created"
          ? email.sendActorAddedNotification
          : email.sendActorModifiedNotification,
      ).toHaveBeenCalled();
      expect(notification.create).toHaveBeenCalledWith(
        "user",
        expect.any(String),
        event === "created"
          ? "Vous avez été ajouté comme acteur."
          : "Vos informations d'acteur ont été modifiées.",
        { link: undefined, applicationId: undefined, emailLogId: undefined },
      );
    },
  );

  it("préserve la notification si la lecture du libellé rejette une valeur non Error", async () => {
    const { service, user, application, notification } = setup();
    user.findUnique.mockResolvedValue({
      id: "user",
      emailNotificationsEnabled: false,
    });
    application.getApplicationById.mockRejectedValue("indisponible");
    const warn = jest.spyOn(Logger, "warn").mockImplementation();
    jest.spyOn(Logger, "log").mockImplementation();
    await service["sendActorNotificationIfEnabled"](
      {
        email: "actor@example.org",
        firstname: null,
        lastname: null,
        applicationId: "app",
      },
      "created",
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("indisponible"));
    expect(notification.create).toHaveBeenCalledWith(
      "user",
      expect.any(String),
      "Vous avez été ajouté comme acteur.",
      expect.objectContaining({ applicationId: "app" }),
    );
  });
});

it("poursuit les notifications et le recalcul de qualité après un échec isolé", async () => {
  const { application, service, email, row } = setup();
  const warn = jest.spyOn(Logger, "warn").mockImplementation(() => undefined);
  application.updateApplicationQuality.mockRejectedValueOnce(
    new Error("qualité"),
  );
  email.sendActorModifiedNotification.mockRejectedValueOnce(
    new Error("courriel"),
  );
  const actor = { ...row, firstname: "Lou", lastname: "Martin" };
  try {
    await service.afterTransfer(
      [actor, actor],
      [{ id: "app" }, { id: "autre" }],
      admin.id,
    );
    expect(application.recordQualityCampaignActions).toHaveBeenCalledWith(
      "autre",
      admin.id,
    );
    expect(email.sendActorModifiedNotification).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(2);
  } finally {
    warn.mockRestore();
  }
});
