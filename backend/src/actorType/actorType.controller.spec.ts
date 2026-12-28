import { plainToInstance } from "class-transformer";
import { ActorTypeController } from "./actorType.controller";
import { ActorTypeService } from "./actorType.service";
import { ActorTypeFiltersDto } from "./dto/actor-type-filters.dto";
describe("Administration des types d'acteur", () => {
  it("transmet la matrice et l'auteur de sa modification au service", async () => {
    const updatePermsMatrix = jest.fn().mockResolvedValue([]);
    const controller = new ActorTypeController(
      {
        updatePermsMatrix,
      } as unknown as ActorTypeService,
      {} as never,
      {} as never,
    );
    await expect(controller.updateMatrix([], "admin")).resolves.toEqual([]);
    expect(updatePermsMatrix).toHaveBeenCalledWith([], "admin");
  });
  const row = {
    id: "type",
    code: "MOA",
    label: "Maîtrise d'ouvrage",
    description: "Suivi",
    roleTypeId: "role",
  };
  function setup() {
    const actorType = {
      paginate: jest.fn(),
      create: jest.fn().mockResolvedValue({
        ...row,
        roleType: { id: "role", code: "R", label: "Rôle" },
      }),
      update: jest.fn().mockResolvedValue(row),
      findUnique: jest.fn().mockResolvedValue(row),
    };
    const metadata = { findMany: jest.fn(), create: jest.fn() };
    const controller = new ActorTypeController(
      new ActorTypeService({
        actorType,
        metadata,
        $transaction: (work) => work({ actorType, metadata }),
      } as never),
      {} as never,
      {} as never,
    );
    return { controller, actorType, metadata };
  }
  it("crée le type rattaché à un rôle et permet de modifier son libellé", async () => {
    const { controller, actorType } = setup();
    await expect(controller.create(row, "admin")).resolves.toEqual(row);
    expect(actorType.create.mock.calls[0][0].data).toMatchObject({
      roleType: { connect: { id: "role" } },
    });
    expect(actorType.create.mock.calls[0][0].data).not.toHaveProperty(
      "appPermissions",
    );
    await expect(controller.findOne(row.id)).resolves.toEqual(row);
    await controller.update(row.id, { label: "Unité" });
    expect(actorType.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: row.id },
        data: { label: "Unité" },
      }),
    );
  });
  it("inclut le type système seulement à la demande et traduit l'ancien historique", async () => {
    const { controller, actorType, metadata } = setup();
    await controller.findAll({});
    await controller.findAll(
      plainToInstance(ActorTypeFiltersDto, { includeSystem: "true" }),
    );
    expect(actorType.paginate.mock.calls.map(([q]) => q.where)).toEqual([
      { isDefault: false },
      {},
    ]);
    const date = new Date();
    metadata.findMany.mockResolvedValue([
      {
        id: "entry",
        createdAt: date,
        description: "**Lecture**",
        createdBy: { email: "a@example.org" },
      },
    ]);
    await expect(controller.getMatrixHistory()).resolves.toEqual([
      {
        id: "entry",
        createdAt: date,
        description: "<b>Lecture</b>",
        changedByEmail: "a@example.org",
      },
    ]);
  });
});
