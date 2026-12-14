import { trimTrailingSlashes } from "./common/utils/path.utils";
// src/main.ts
import type { INestApplication } from "@nestjs/common";
import type { AppConfig } from "./config/configs/app.config";
import type { OidcConfig } from "./config/configs/oidc.config";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { stringify } from "yaml";
import {
  swaggerAccessibilityCss,
  swaggerAccessibilityPlugin,
  swaggerDownloadUrlPlugin,
} from "./swagger-ui-accessibility";
import { ApiErrorDto } from "./common/dto/api-error.dto";
import { API_KEY_HEADER } from "./utils/constants.util";
import { swaggerDocumentationLanguage } from "./swagger-documentation-language";
import {
  PERMISSIONS_LABELS,
  RolesWording,
} from "./permissions/permission-labels";

const API_PREFIX = "/api/v2";
const SWAGGER_PATH = "/swagger";

function getRealmUrl(configUrl: string) {
  return trimTrailingSlashes(
    configUrl.trim().replace(/\/\.well-known\/openid-configuration\/?$/, ""),
  );
}

function getSwaggerPublicUrl(
  options: Pick<AppConfig, "host" | "port" | "swaggerPublicUrl">,
) {
  if (options.swaggerPublicUrl) {
    return trimTrailingSlashes(options.swaggerPublicUrl.trim());
  }

  const host = options.host === "0.0.0.0" ? "localhost" : options.host;

  return `http://${host}:${options.port}`;
}

// Configuration de Swagger
export function setupSwagger(
  app: INestApplication,
  options: Pick<
    AppConfig,
    "host" | "port" | "swaggerPublicUrl" | "writeYaml" | "onlyWriteSwagger"
  >,
  oidcConfig: Pick<OidcConfig, "configUrl" | "clientId">,
) {
  const realmUrl = getRealmUrl(oidcConfig.configUrl);
  const swaggerPublicUrl = getSwaggerPublicUrl(options);

  const config = new DocumentBuilder()
    .setTitle("API Référentiel Applications")
    .setDescription("API pour la gestion des applications")
    .setVersion("2.0")
    .addOAuth2(
      {
        type: "oauth2",
        description: "Authentification OAuth2 avec OIDC",
        flows: {
          authorizationCode: {
            authorizationUrl: `${realmUrl}/protocol/openid-connect/auth`,
            tokenUrl: `${realmUrl}/protocol/openid-connect/token`,
            refreshUrl: `${realmUrl}/protocol/openid-connect/token`,
            scopes: {
              openid: "Scope OpenID",
              profile: "Scope du profil",
            },
          },
        },
      },
      "oauth2",
    )
    .addApiKey(
      {
        type: "apiKey",
        name: API_KEY_HEADER,
        in: "header",
        description: "Authentification par token",
      },
      "api_key",
    )
    .addSecurityRequirements("oauth2")
    .addSecurityRequirements("api_key")
    .addGlobalResponse({
      status: "default",
      description: "Erreur HTTP avec un code stable et un message en anglais.",
      type: ApiErrorDto,
    })
    .build();

  const document = SwaggerModule.createDocument(app, config);
  // Le client généré conserve la correspondance par code, quel que soit l’ordre des enums.
  const labels = { Permission: PERMISSIONS_LABELS, Roles: RolesWording };
  for (const [name, wording] of Object.entries(labels)) {
    const schema = document.components?.schemas?.[name];
    if (schema) Object.assign(schema, { "x-labels": wording });
  }

  Object.assign(document, {
    "x-refapp-documentation-language": swaggerDocumentationLanguage,
  });

  SwaggerModule.setup(SWAGGER_PATH, app, document, {
    explorer: true,
    customSiteTitle: "Documentation API — Référentiel Applications",
    customCss: swaggerAccessibilityCss,
    jsonDocumentUrl: `${SWAGGER_PATH}/json`,
    yamlDocumentUrl: `${SWAGGER_PATH}/yaml`,
    useGlobalPrefix: true,
    swaggerOptions: {
      plugins: [swaggerDownloadUrlPlugin, swaggerAccessibilityPlugin],
      oauth2RedirectUrl: `${swaggerPublicUrl}${API_PREFIX}${SWAGGER_PATH}/oauth2-redirect.html`,
      usePkceWithAuthorizationCodeGrant: true,
      initOAuth: {
        scopes: ["openid", "profile"],
        clientId: oidcConfig.clientId,
      },
    },
  });

  if (options.writeYaml) {
    const yamlContent = stringify(document, {});
    // Écriture au format YAML
    setTimeout(() => {
      writeFile(
        join(__dirname, "../..", "openapi", "swagger.yaml"),
        yamlContent,
      )
        .catch((error) => {
          console.error("Error writing Swagger YAML file:", error);
        })
        .finally(() => {
          if (options.onlyWriteSwagger) {
            // Si on ne veut que générer le fichier YAML et pas démarrer l'application
            process.exit(0);
          }
        });
    }, 1000);
  }
}
