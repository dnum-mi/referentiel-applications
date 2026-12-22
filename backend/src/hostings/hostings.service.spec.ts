import type { Requestor } from "../user/entities/user.entity";
import type { PrismaService } from "../prisma/prisma.service";
import { Hosting } from "./entities/hosting.entity";
import { HostingsController } from "./hostings.controller";
import { HostingsService } from "./hostings.service";

it("counts all hostings and returns the hosting with its option", async () => {
  const row = Object.assign(new Hosting(), {
    id: "hosting",
    applicationId: "app",
    label: "Principal",
    hostingOptionId: "option",
  });
  const hosting = {
    count: jest.fn().mockResolvedValue(12),
    findUnique: jest.fn().mockResolvedValue(row),
  };
  const service = new HostingsService(
    { hosting } as unknown as PrismaService,
    undefined,
    undefined,
  );
  await expect(
    new HostingsController(service).countAllHostings({
      role: "ADMIN",
    } as Requestor),
  ).resolves.toBe(12);
  await expect(
    service.findOneHosting(row.id, row.applicationId),
  ).resolves.toEqual(row);
  expect(hosting.findUnique).toHaveBeenCalledWith({
    where: { id: row.id },
    include: { hostingOption: true },
  });
});
