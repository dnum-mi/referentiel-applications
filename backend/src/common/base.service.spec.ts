import { BaseService } from "./base.service";

it("renvoie le nombre total du modèle", async () => {
  const model = { count: jest.fn().mockResolvedValue(12) };
  await expect(new BaseService(model, undefined).countAll()).resolves.toBe(12);
  expect(model.count).toHaveBeenCalledWith();
});
