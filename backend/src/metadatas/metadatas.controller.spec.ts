import { MetadatasController } from "./metadatas.controller";
import type { MetadatasService } from "./metadatas.service";
it("récupère les identités et l'application pour une entrée de l'historique", async () => {
  const findOne = jest.fn().mockResolvedValue({ id: "m" });
  const controller = new MetadatasController({
    findOne,
  } as unknown as MetadatasService);
  await expect(controller.findOne("m")).resolves.toEqual({ id: "m" });
  expect(findOne).toHaveBeenCalledWith("m", {
    application: true,
    createdBy: true,
    impersonator: true,
  });
});
