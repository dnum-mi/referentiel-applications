import type { OpenAPIObject } from "@nestjs/swagger";
import type {
  ReferenceObject,
  ResponseObject,
} from "@nestjs/swagger/dist/interfaces/open-api-spec.interface";
import request from "supertest";
import { setupTestSuite } from "./setup";

const methods = [
  "get",
  "post",
  "put",
  "delete",
  "patch",
  "options",
  "head",
] as const;
describe("Test Swagger documentation", () => {
  const app = setupTestSuite();
  let openapiSpec: OpenAPIObject = {
    info: {
      title: "Referentiel Applications API",
      version: "1.0.0",
      description: "API documentation for Referentiel Applications",
    },
    openapi: "3.0.0",
    paths: {},
  };

  beforeAll(async () => {
    const response = await request(app().getHttpServer()).get("/swagger/json");
    openapiSpec = response.body as OpenAPIObject;
  });

  it("should return the OpenAPI spec", async () => {
    expect(Object.keys(openapiSpec.paths).length).toBeGreaterThan(0);
  });

  it("test all paths and responses", () => {
    const pathsAllowedWithoutBody = [
      "/users/me/subscribe/{appId}",
      "/applications/{applicationId}/export/powerpoint",
      "/applications/{applicationId}/export/html",
      "/applications/{applicationId}/compliances/ecoindex/scan",
      "/users/{id}/sync-organization-from-maia",
      "/users/{id}/impersonate",
      "/users/impersonate/stop",
      "/users/{id}/block",
      "/users/{id}/unblock",
      "/actors/sync-maia",
      "/email/digest",
      // Revue des corrélations (#2281) : ces trois actions n'ont pas de
      // charge utile — la suggestion est identifiée par son id dans l'URL,
      // et la détection se lance sans paramètre.
      "/correlation-suggestions/run",
      "/correlation-suggestions/{id}/accept",
      "/correlation-suggestions/{id}/reject",
      "/notifications/{id}/read",
      "/notifications/read-all",
      "/quality-campaigns/{id}/send",
      "/quality-campaigns/{id}/send-sponsor-report",
    ];
    for (const [path, pathObject] of Object.entries(openapiSpec.paths)) {
      for (const method of methods) {
        if (!pathObject[method]) {
          continue;
        }

        const isMutationMethod = ["post", "put", "patch"].includes(method);
        const hasBody = !!pathObject[method].requestBody;
        const isException = pathsAllowedWithoutBody.includes(path);

        if (isMutationMethod && !hasBody && !isException) {
          throw new Error(
            `Missing request body: ${method.toUpperCase()} ${path}. If this is intentional, add "${path}" to pathsAllowedWithoutBody in the test file.`,
          );
        }

        try {
          expect(pathObject[method].responses).toBeDefined();
        } catch (error) {
          throw new Error(
            `Missing responses: ${method.toUpperCase()} ${path}: ${error}`,
            { cause: error },
          );
        }

        try {
          expect(
            pathObject[method].description || pathObject[method].summary,
          ).toBeDefined();
        } catch (error) {
          throw new Error(
            `Missing description or summary: ${method.toUpperCase()} ${path}: ${error}`,
            { cause: error },
          );
        }

        for (const [code, response] of Object.entries(
          pathObject[method].responses,
        )) {
          const castedResponse = response as ResponseObject | ReferenceObject;
          try {
            expect(response).toBeDefined();
          } catch (error) {
            throw new Error(
              `Missing object: ${method.toUpperCase()} ${path} ${code}: ${error}`,
              { cause: error },
            );
          }
          if (
            !["202", "204", "404", "403", "409", "503"].includes(code) &&
            !("$ref" in castedResponse) &&
            !("content" in castedResponse)
          ) {
            throw new Error(
              `Missing ref or content: ${method.toUpperCase()} ${path} ${code}`,
            );
          }
        }
      }
    }
  });

  it("does not expose empty DTO schemas", async () => {
    const response = await request(app().getHttpServer()).get("/swagger/yaml");
    const openapiYaml = response.text;
    expect(openapiYaml).not.toContain("properties: {}");
  });

  it.each([
    {
      name: "ApplicationMinimalDto",
      properties: { id: { type: "string" }, label: { type: "string" } },
      required: ["id", "label"],
    },
    {
      name: "Notifier",
      properties: { id: { type: "string" }, email: { type: "string" } },
      required: ["id", "email"],
    },
    {
      name: "ActionLogUserDto",
      properties: { id: { type: "string" }, email: { type: "string" } },
      required: ["id", "email"],
    },
    {
      name: "CreateReportRequestDto",
      properties: {
        applicationId: { type: "string" },
        description: { type: "string" },
        notes: { type: "string", default: "" },
      },
      required: ["description"],
    },
  ])(
    "documents the $name contract without the CLI plugin",
    ({ name, ...schema }) => {
      expect(openapiSpec.components?.schemas?.[name]).toEqual({
        type: "object",
        ...schema,
      });
    },
  );
});
