import type { Requestor } from "../user/entities/user.entity";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import type { PrismaService } from "../prisma/prisma.service";
import { ComplianceController } from "./compliances.controller";
import { CompliancesService } from "./compliances.service";
import { Compliance } from "./entities/compliance.entity";
import { EcoIndexUnavailableException } from "./errors/ecoindex-unavailable.exception";
import { calculateEcoIndexMetricsFromUrl } from "./utils/ecoindex.utils";

jest.mock("./utils/ecoindex.utils");

describe("CompliancesService", () => {
  const application = { findUnique: jest.fn() };
  const compliance = {
    findUnique: jest.fn(),
    count: jest.fn(),
    updateMany: jest.fn(),
  };
  const service = new CompliancesService(
    { application, compliance } as unknown as PrismaService,
    undefined,
    undefined,
  );

  beforeEach(() => jest.resetAllMocks());

  it("returns the total from the compliance table", async () => {
    compliance.count.mockResolvedValue(17);
    await expect(
      new ComplianceController(service).countAllCompliances({
        role: "ADMIN",
      } as Requestor),
    ).resolves.toBe(17);
  });

  it("requires an existing application before storing compliance", async () => {
    application.findUnique.mockResolvedValue(null);
    await expect(
      service.createOrUpdateByApplicationId("missing", {}),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("requires a configured target before scanning", async () => {
    compliance.findUnique.mockResolvedValue(new Compliance());
    await expect(
      service.calculateAndStoreLatestEcoIndex("app"),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(calculateEcoIndexMetricsFromUrl).not.toHaveBeenCalled();
  });

  it("preserves a rejected target and wraps a network failure as HTTP 502", async () => {
    const record = Object.assign(new Compliance(), {
      id: "c",
      eco_index_target_url: "https://site.example",
    });
    compliance.findUnique.mockResolvedValue(record);
    const invalid = new BadRequestException("Invalid target");
    const offline = new Error("Service unavailable");
    jest
      .mocked(calculateEcoIndexMetricsFromUrl)
      .mockRejectedValueOnce(invalid)
      .mockRejectedValueOnce(offline);
    await expect(service.calculateAndStoreLatestEcoIndex("app")).rejects.toBe(
      invalid,
    );
    const result = service.calculateAndStoreLatestEcoIndex("app");
    await expect(result).rejects.toBeInstanceOf(EcoIndexUnavailableException);
    await expect(result).rejects.toMatchObject({ status: 502, cause: offline });
    expect(compliance.updateMany).not.toHaveBeenCalled();
  });
});
