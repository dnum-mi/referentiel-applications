jest.mock("src/metadatas/metadatas.service", () => ({
  MetadatasService: class {},
}));
import { DataCatalogController } from "./data-catalog.controller";
it("utilise quinze éléments quand la pagination du client est absente", async () => {
  const service = {
    findAllDescriptions: jest.fn().mockResolvedValue([]),
    findByApplication: jest.fn().mockResolvedValue([]),
  };
  const controller = new DataCatalogController(service as never);
  await controller.findAllDescriptions({} as never);
  expect(service.findAllDescriptions).toHaveBeenCalledWith(0, 15, undefined);
  await controller.findByApplication("a", {});
  expect(service.findByApplication).toHaveBeenCalledWith(
    "a",
    0,
    15,
    undefined,
    undefined,
  );
});
