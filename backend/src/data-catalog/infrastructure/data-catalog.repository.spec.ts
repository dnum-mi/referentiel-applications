import { DataCatalogPrismaRepository } from "./data-catalog.repository";

it("une mise à jour partielle conserve familles, tags et sources non fournis", async () => {
  const update = jest
    .fn()
    .mockResolvedValue({ id: "data", description: "Corrigée" });
  const repo = new DataCatalogPrismaRepository({
    dataDescription: { update },
  } as never);
  await repo.updateDescription("data", { description: "Corrigée" });
  expect(update).toHaveBeenCalledWith(
    expect.objectContaining({
      data: {
        name: undefined,
        description: "Corrigée",
        officialUrl: undefined,
        families: undefined,
        tags: undefined,
        applicationsSource: undefined,
      },
    }),
  );
});
it("le tri explicite par nom utilise le libellé de la donnée", async () => {
  const paginate = jest.fn().mockResolvedValue([]);
  const repo = new DataCatalogPrismaRepository({
    dataApplication: { paginate },
  } as never);
  await repo.findByApplicationId("app", 0, 15, "asc", "name");
  expect(paginate).toHaveBeenCalledWith(
    expect.objectContaining({ orderBy: { dataDescription: { name: "asc" } } }),
  );
});
