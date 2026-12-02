import { CorrelationSuggestionController } from "./correlation-suggestion.controller";
import type { CorrelationSuggestionService } from "./correlation-suggestion.service";

it("déclenche une détection et transmet l'auteur de chaque décision", async () => {
  const methods = {
    runDetection: jest.fn().mockResolvedValue({ created: 2 }),
    accept: jest.fn(),
    reject: jest.fn(),
  };
  const controller = new CorrelationSuggestionController(
    methods as unknown as CorrelationSuggestionService,
  );
  await expect(controller.run()).resolves.toEqual({ created: 2 });
  await controller.accept("s1", "u1");
  await controller.reject("s2", "u2");
  expect(methods.accept).toHaveBeenCalledWith("s1", "u1");
  expect(methods.reject).toHaveBeenCalledWith("s2", "u2");
});
