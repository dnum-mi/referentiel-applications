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
  const references = { findOrganizationByMaiaRef: jest.fn() };
  const service = new ActorService(
    application as never,
    undefined,
    email as never,
    undefined,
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
    references,
    service,
    controller: new ActorController(service),
  };
}
describe("Administration des acteurs", () => {
  afterEach(() => jest.restoreAllMocks());
  it("renvoie le nombre total d’acteurs", async () => {
    await expect(setup().controller.countAllActors()).resolves.toBe(3);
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
});
