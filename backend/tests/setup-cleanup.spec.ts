import { Test } from "@nestjs/testing";
import { setupTestSuite } from "./setup";

jest.mock("../src/app.module", () => ({ AppModule: class {} }));

it("nettoie sans erreur lorsqu'une application de test n'a pas pu démarrer", async () => {
  let start: (() => Promise<void>) | undefined;
  let stop: (() => Promise<void>) | undefined;
  const before = jest
    .spyOn(global, "beforeAll")
    .mockImplementation((callback) => {
      start = callback as () => Promise<void>;
    });
  const after = jest
    .spyOn(global, "afterAll")
    .mockImplementation((callback) => {
      stop = callback as () => Promise<void>;
    });
  const failure = new Error("initialisation refusée");
  const builder = Test.createTestingModule({});
  const compile = jest.spyOn(builder, "compile").mockRejectedValue(failure);
  const create = jest
    .spyOn(Test, "createTestingModule")
    .mockReturnValue(builder);
  try {
    setupTestSuite();
    await expect(start?.()).rejects.toBe(failure);
    await expect(stop?.()).resolves.toBeUndefined();
  } finally {
    before.mockRestore();
    after.mockRestore();
    compile.mockRestore();
    create.mockRestore();
  }
});
