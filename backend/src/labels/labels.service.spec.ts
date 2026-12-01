import { NotFoundException } from "@nestjs/common";
import type { PrismaService } from "../prisma/prisma.service";
import { Label } from "./entities/label.entity";
import { LabelsService } from "./labels.service";

describe("LabelsService", () => {
  const label = {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  };
  const service = new LabelsService(
    { label } as unknown as PrismaService,
    undefined,
  );
  const current = Object.assign(new Label(), {
    id: "l",
    applicationId: "app",
    value: "Courant",
    metadatas: [{ createdAt: new Date("2025-01-01") }],
  });

  it("sorts dated aliases first and keeps undated aliases at the end", async () => {
    const undated = { value: "Sans date", metadatas: [] };
    const older = {
      value: "Ancien",
      metadatas: [{ createdAt: new Date("2020-01-01") }],
    };
    label.findMany.mockResolvedValue([undated, older, current]);
    await expect(service.findAllSorted("app")).resolves.toEqual([
      current,
      older,
      undated,
    ]);
  });

  it("remonte un alias daté lorsqu'un alias sans date est comparé en premier", async () => {
    const withoutDate = { value: "Sans date", metadatas: [] };
    label.findMany.mockResolvedValue([current, withoutDate]);
    await expect(service.findAllSorted("app")).resolves.toEqual([
      current,
      withoutDate,
    ]);
  });

  it("returns the current alias, or reports an empty application", async () => {
    label.findMany.mockResolvedValueOnce([current]).mockResolvedValueOnce([]);
    await expect(service.findCurrentLabel("app")).resolves.toEqual(current);
    await expect(service.findCurrentLabel("empty")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("checks application ownership before updating an alias", async () => {
    label.findUnique.mockResolvedValue(current);
    await expect(
      service.update(
        current.id,
        { value: "Nouveau" },
        { applicationId: "other" },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(label.update).not.toHaveBeenCalled();
  });
});
