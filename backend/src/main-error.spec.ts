import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

jest.mock("./app.module", () => ({ AppModule: class {} }));
jest.mock("./swagger-config");
it("signale un échec du démarrage et termine le processus en erreur", async () => {
  const create = jest
    .spyOn(NestFactory, "create")
    .mockRejectedValue(new TypeError("échec"));
  const error = jest.spyOn(Logger, "error").mockImplementation();
  const exit = jest
    .spyOn(process, "exit")
    .mockImplementation(() => undefined as never);
  try {
    await import("./main");
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(error).toHaveBeenCalledWith(
      "Échec du démarrage de l’application (TypeError).",
      "Bootstrap",
    );
    expect(exit).toHaveBeenCalledWith(1);
  } finally {
    exit.mockRestore();
    error.mockRestore();
    create.mockRestore();
  }
});
