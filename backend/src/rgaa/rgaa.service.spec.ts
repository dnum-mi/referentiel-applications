import { ConflictException, NotFoundException } from "@nestjs/common";
import type { PrismaService } from "src/prisma/prisma.service";
import { RgaaCompliance } from "./entities/rgaa-compliance.entity";
import { RgaaService } from "./rgaa.service";

describe("RgaaService", () => {
  const application = { findUnique: jest.fn() };
  const rgaaCompliance = {
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const service = new RgaaService(
    { application, rgaaCompliance } as unknown as PrismaService,
    undefined,
    undefined,
  );
  const existing = Object.assign(new RgaaCompliance(), {
    id: "rgaa",
    applicationId: "app",
    service_url: "https://old.example",
  });

  beforeEach(() => jest.resetAllMocks());

  it("crée une conformité sans URL de service sans recherche de doublon", async () => {
    application.findUnique.mockResolvedValue({ id: "app" });
    rgaaCompliance.create.mockResolvedValue(existing);
    await expect(service.createRgaa("app", {})).resolves.toEqual(existing);
    expect(rgaaCompliance.findUnique).not.toHaveBeenCalled();
  });

  it("accepte une URL de service modifiée et disponible", async () => {
    rgaaCompliance.findUnique
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existing);
    rgaaCompliance.update.mockResolvedValue({
      ...existing,
      service_url: "https://new.example",
    });
    await expect(
      service.updateRgaa("rgaa", "app", { service_url: "https://new.example" }),
    ).resolves.toMatchObject({ service_url: "https://new.example" });
    expect(rgaaCompliance.update).toHaveBeenCalledTimes(1);
  });

  it("rejects a compliance record for an unknown application", async () => {
    application.findUnique.mockResolvedValue(null);
    await expect(service.createRgaa("unknown", {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("requires a record that belongs to the application before any write", async () => {
    rgaaCompliance.findUnique.mockResolvedValue(existing);
    await expect(
      service.updateRgaa(existing.id, "other", {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.deleteRgaa(existing.id, "other"),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(rgaaCompliance.update).not.toHaveBeenCalled();
    expect(rgaaCompliance.delete).not.toHaveBeenCalled();
  });

  it("rejects a change to an already registered service URL", async () => {
    const service_url = "https://occupied.example";
    rgaaCompliance.findUnique
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce({ id: "other" });
    await expect(
      service.updateRgaa(existing.id, existing.applicationId, { service_url }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(rgaaCompliance.findUnique).toHaveBeenLastCalledWith({
      where: {
        applicationId_service_url: {
          applicationId: existing.applicationId,
          service_url,
        },
      },
    });
  });
});
