import type { INestApplication } from "@nestjs/common";
import type { TestingModule } from "@nestjs/testing";
import type { PrismaClient } from "@prisma/client";
import { Test } from "@nestjs/testing";
import { AppModule } from "../src/app.module";
import { setupGlobalValidation } from "../src/config/app-config";
import { jwtValidationConfig } from "../src/config/configs";
import { setupSwagger } from "../src/swagger-config";
import { getPrismaClient } from "./fakers/prisma";

export async function setupApp(): Promise<INestApplication> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(jwtValidationConfig.KEY)
    .useValue({ disabled: true })
    .compile();

  const app = moduleFixture.createNestApplication();

  // Use the same validation configuration as the main app
  setupGlobalValidation(app);

  setupSwagger(
    app,
    {
      host: "localhost",
      port: 3500,
      writeYaml: false,
      onlyWriteSwagger: false,
    },
    {
      configUrl: process.env.OIDC_CONFIG_URL,
      clientId: process.env.OIDC_CLIENT_ID,
    },
  );
  // Une écoute par suite, y compris pour les tests qui utilisent setupApp directement.
  // SuperTest réutilise le serveur au lieu de changer de port entre deux requêtes.
  await app.listen(0, "127.0.0.1");
  return app;
}

export function setupTestSuite() {
  let app: INestApplication;
  let prisma: PrismaClient;

  beforeAll(async () => {
    app = await setupApp();
    prisma = getPrismaClient();
  });

  afterAll(async () => {
    try {
      if (prisma) await prisma.$disconnect();
    } finally {
      if (app) await app.close();
    }
  });

  return () => app;
}
