import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import type { PrismaService } from "../prisma/prisma.service";
import { TechnicalDebtInfo } from "./entities/technical-debt-info.entity";
import { UpdateTechnicalDebtInfoDto } from "./dto/update-technical-debt-info.dto";
import { TechnicalDebtInfoService } from "./technical-debt-info.service";

describe("technical debt assessments", () => {
  it("filters assessment history by application, most recent first", async () => {
    const assessment = Object.assign(new TechnicalDebtInfo(), {
      applicationId: "app",
      technicalMaturity: 3.25,
    });
    const page = { results: [assessment], total: 1 };
    const paginate = jest.fn().mockResolvedValue(page);
    const service = new TechnicalDebtInfoService(
      { technicalDebtInfo: { paginate } } as unknown as PrismaService,
      undefined,
      undefined,
    );
    await expect(
      service.findByApplicationId("app", { page: 0, pageSize: 5 }),
    ).resolves.toEqual(page);
    expect(paginate).toHaveBeenCalledWith({
      where: { applicationId: "app" },
      orderBy: { createdAt: "desc" },
      page: 0,
      pageSize: 5,
    });
  });
  it("allows partial scores and retains the allowed score range", () => {
    expect(
      validateSync(
        plainToInstance(UpdateTechnicalDebtInfoDto, {
          technicalMaturity: 3.25,
        }),
      ),
    ).toEqual([]);
    expect(
      validateSync(
        plainToInstance(UpdateTechnicalDebtInfoDto, { technicalMaturity: 6 }),
      ),
    ).toEqual([
      expect.objectContaining({
        property: "technicalMaturity",
        constraints: expect.objectContaining({ max: expect.any(String) }),
      }),
    ]);
  });
});
