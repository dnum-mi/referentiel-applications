import { NotFoundException } from "@nestjs/common";
import { plainToInstance } from "class-transformer";
import type { PrismaService } from "../prisma/prisma.service";
import { ApplicationStatusDto } from "./dto/application-status.dto";
import { ApplicationStatus } from "./entities/status.entity";
import { StatusesController } from "./statuses.controller";
import { StatusesService } from "./statuses.service";

it("transforms a serialized status date back into a Date", () => {
  const status = Object.assign(new ApplicationStatus(), {
    id: "id",
    applicationId: "app",
    statusDate: new Date("2025-12-01T00:00:00Z"),
  });
  const decoded = plainToInstance(
    ApplicationStatusDto,
    JSON.parse(JSON.stringify(status)) as Record<string, unknown>,
  );
  expect(decoded.statusDate).toEqual(status.statusDate);
});

it("rejects a status outside the requested application's history", async () => {
  const applicationStatus = {
    findUnique: jest
      .fn()
      .mockResolvedValue({ id: "id", applicationId: "other" }),
    update: jest.fn(),
  };
  const service = new StatusesService({
    applicationStatus,
  } as unknown as PrismaService);
  const controller = new StatusesController(service, undefined, undefined);
  await expect(
    controller.update("app", "id", { version: "v2" }, undefined),
  ).rejects.toBeInstanceOf(NotFoundException);
  expect(applicationStatus.update).not.toHaveBeenCalled();
});
