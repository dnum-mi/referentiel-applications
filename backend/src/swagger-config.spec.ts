import type { INestApplication } from "@nestjs/common";
import { SwaggerModule } from "@nestjs/swagger";
import { writeFile } from "node:fs/promises";
import { parse } from "yaml";
import { setupSwagger } from "./swagger-config";
import {
  PERMISSIONS_LABELS,
  RolesWording,
} from "./permissions/permission-labels";

jest.mock("node:fs/promises", () => ({
  ...jest.requireActual("node:fs/promises"),
  writeFile: jest.fn(),
}));

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("utilise localhost pour l'écoute sur toutes les interfaces", () => {
  jest
    .spyOn(SwaggerModule, "createDocument")
    .mockImplementation((_app, config) => ({ ...config, paths: {} }));
  const setup = jest.spyOn(SwaggerModule, "setup").mockImplementation();
  setupSwagger(
    {} as INestApplication,
    { host: "0.0.0.0", port: 3500, writeYaml: false, onlyWriteSwagger: false },
    {
      configUrl: "https://idp.example/.well-known/openid-configuration",
      clientId: "docs",
    },
  );
  expect(setup.mock.calls[0][3].swaggerOptions.oauth2RedirectUrl).toBe(
    "http://localhost:3500/api/v2/swagger/oauth2-redirect.html",
  );
});

it.each([true, false])(
  "exports YAML for a configured public URL (write succeeds: %s)",
  async (success) => {
    jest.useFakeTimers();
    jest
      .spyOn(SwaggerModule, "createDocument")
      .mockImplementation((_app, config) => ({
        ...config,
        paths: {},
        components: {
          schemas: {
            Permission: { type: "string" },
            Roles: { type: "string" },
          },
        },
      }));
    const setup = jest.spyOn(SwaggerModule, "setup").mockImplementation();
    const error = new Error("read only");
    if (success) jest.mocked(writeFile).mockResolvedValue();
    else jest.mocked(writeFile).mockRejectedValue(error);
    const exit = jest
      .spyOn(process, "exit")
      .mockImplementation((): never => undefined as never);
    const report = jest.spyOn(console, "error").mockImplementation();
    setupSwagger(
      {} as INestApplication,
      {
        host: "localhost",
        port: 80,
        swaggerPublicUrl: " https://refapp.example.org/ ",
        writeYaml: true,
        onlyWriteSwagger: success,
      },
      {
        configUrl: "https://idp.example.org/.well-known/openid-configuration",
        clientId: "docs",
      },
    );
    expect(setup.mock.calls[0][3].swaggerOptions.oauth2RedirectUrl).toBe(
      "https://refapp.example.org/api/v2/swagger/oauth2-redirect.html",
    );
    await jest.runAllTimersAsync();
    const [file, contents] = jest.mocked(writeFile).mock.lastCall;
    expect(file).toEqual(expect.stringMatching(/openapi\/swagger\.yaml$/));
    expect(parse(String(contents))).toMatchObject({
      info: { version: "2.0" },
      components: {
        schemas: {
          Permission: { type: "string", "x-labels": PERMISSIONS_LABELS },
          Roles: { type: "string", "x-labels": RolesWording },
        },
      },
      "x-refapp-documentation-language": { default: "fr" },
    });
    if (success) expect(exit).toHaveBeenCalledWith(0);
    else {
      expect(report).toHaveBeenCalledWith(
        "Error writing Swagger YAML file:",
        error,
      );
      expect(exit).not.toHaveBeenCalled();
    }
  },
);
