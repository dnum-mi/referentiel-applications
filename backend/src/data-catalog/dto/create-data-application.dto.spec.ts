import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { Test } from "@nestjs/testing";
import {
  DataUpdateFrequency,
  OpenDataStatus as PrismaOpenDataStatus,
} from "@prisma/client";
import {
  DataApplicationDto,
  OpenDataStatus,
  UpdateFrequency,
} from "./create-data-application.dto";

it("expose les mêmes valeurs métier que les énumérations persistées", () => {
  expect(OpenDataStatus).toBe(PrismaOpenDataStatus);
  expect(UpdateFrequency).toBe(DataUpdateFrequency);
});

it("documente les références et expositions imbriquées d'une donnée applicative", async () => {
  const module = await Test.createTestingModule({}).compile();
  const app = module.createNestApplication();
  try {
    await app.init();
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle("Data schema contract").build(),
      { extraModels: [DataApplicationDto] },
    );
    const schemas = document.components.schemas;

    expect(schemas.DataApplicationDto).toMatchObject({
      properties: {
        dataDescription: { $ref: "#/components/schemas/DataDescriptionDto" },
        sensibility: { $ref: "#/components/schemas/DataSensibilityDto" },
        exposures: {
          type: "array",
          items: { $ref: "#/components/schemas/DataExposureDto" },
        },
      },
      required: expect.arrayContaining(["dataDescription"]),
    });
    for (const optional of ["sensibility", "exposures"]) {
      expect(schemas.DataApplicationDto).not.toMatchObject({
        required: expect.arrayContaining([optional]),
      });
    }
    expect(schemas.DataDescriptionDto).toHaveProperty("properties.name");
    expect(schemas.DataSensibilityDto).toHaveProperty("properties.color");
    expect(schemas.DataExposureDto).toHaveProperty("properties.endpoint");
  } finally {
    await app.close();
  }
});
