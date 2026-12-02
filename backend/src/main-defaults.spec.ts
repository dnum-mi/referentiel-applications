import { Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";

jest.mock("./app.module", () => ({ AppModule: class {} }));
jest.mock("./config/app-config", () => ({ setupGlobalValidation: jest.fn() }));
jest.mock("./swagger-config", () => ({ setupSwagger: jest.fn() }));
jest.mock("helmet", () => () => jest.fn());

it("démarre sans origine CORS autorisée si la variable n'est pas renseignée", async () => {
  const env = { ...process.env };
  delete env.ALLOWED_ORIGINS;
  const restore = jest.replaceProperty(process, "env", env);
  const app = {
    get: (token: unknown) =>
      token === ConfigService
        ? { get: () => ({ port: 3500, host: "localhost" }) }
        : {},
    useLogger: jest.fn(),
    setGlobalPrefix: jest.fn(),
    use: jest.fn(),
    enableCors: jest.fn(),
    listen: jest.fn(),
  };
  const create = jest
    .spyOn(NestFactory, "create")
    .mockResolvedValue(
      app as unknown as Awaited<ReturnType<typeof NestFactory.create>>,
    );
  const log = jest.spyOn(Logger.prototype, "log").mockImplementation();
  try {
    await import("./main");
    await Promise.resolve();
    expect(app.enableCors).toHaveBeenCalledWith({
      origin: [],
      credentials: true,
    });
    expect(app.listen).toHaveBeenCalledWith(3500, "localhost");
  } finally {
    restore.restore();
    create.mockRestore();
    log.mockRestore();
  }
});
