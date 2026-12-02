import { Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { Logger as PinoLogger } from "nestjs-pino";
import type { RequestHandler } from "express";
import { setupGlobalValidation } from "./config/app-config";
import { setupSwagger } from "./swagger-config";

jest.mock("./app.module", () => ({ AppModule: class {} }));
jest.mock("./config/app-config");
jest.mock("./swagger-config");
jest.mock("helmet", () => () => mockHelmet);
const mockHelmet = jest.fn();
const appConfig = { port: 3010, host: "127.0.0.1" };
const oidcConfig = { clientId: "backend" };

it("starts the configured API, applies security headers and exempts the Swagger UI", async () => {
  const logger = {};
  const app = {
    get: (token: unknown) =>
      token === ConfigService
        ? { get: (key: string) => (key === "app" ? appConfig : oidcConfig) }
        : logger,
    useLogger: jest.fn(),
    setGlobalPrefix: jest.fn(),
    use: jest.fn<void, [RequestHandler]>(),
    enableCors: jest.fn(),
    listen: jest.fn(),
  };
  const origins = ["https://first.example.org", "https://second.example.org"];
  const environment = jest.replaceProperty(process, "env", {
    ...process.env,
    ALLOWED_ORIGINS: origins.join(","),
  });
  const create = jest
    .spyOn(NestFactory, "create")
    .mockResolvedValue(
      app as unknown as Awaited<ReturnType<typeof NestFactory.create>>,
    );
  const log = jest.spyOn(Logger.prototype, "log").mockImplementation();
  try {
    await import("./main");
    await Promise.resolve();
    expect(create).toHaveBeenCalledWith(expect.any(Function), {
      bufferLogs: true,
    });
    expect(app.get(PinoLogger)).toBe(logger);
    expect(app.useLogger).toHaveBeenCalledWith(logger);
    expect(app.setGlobalPrefix).toHaveBeenCalledWith("/api/v2");
    expect(app.enableCors).toHaveBeenCalledWith({
      origin: origins,
      credentials: true,
    });
    expect(setupSwagger).toHaveBeenCalledWith(app, appConfig, oidcConfig);
    expect(setupGlobalValidation).toHaveBeenCalledWith(app);
    expect(app.listen).toHaveBeenCalledWith(appConfig.port, appConfig.host);
    const middleware = app.use.mock.calls[0][0];
    const next = jest.fn();
    for (const path of [
      "/swagger",
      "/api/v2/swagger/json",
      "/api/v2/applications",
    ]) {
      middleware(
        { path } as Parameters<RequestHandler>[0],
        {} as Parameters<RequestHandler>[1],
        next,
      );
    }
    expect(next).toHaveBeenCalledTimes(2);
    expect(mockHelmet).toHaveBeenCalledTimes(1);
    expect(mockHelmet.mock.calls[0][0].path).toBe("/api/v2/applications");
  } finally {
    environment.restore();
    create.mockRestore();
    log.mockRestore();
  }
});
