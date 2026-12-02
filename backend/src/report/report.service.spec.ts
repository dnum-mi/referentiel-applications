import { CheckPermissions } from "src/common/service/check-permissions.service";
import { PrismaService } from "src/prisma/prisma.service";
import type { Requestor } from "src/user/entities/user.entity";
import { ReportsService } from "./report.service";

it.each(["app-1", undefined])(
  "permet au lecteur autorisé de consulter tous les signalements (application=%s)",
  async (applicationId) => {
    const paginate = jest.fn().mockResolvedValue({ results: [], total: 0 });
    const can = jest.fn().mockResolvedValue(true);
    const service = new ReportsService(
      { report: { paginate } } as unknown as PrismaService,
      { can } as unknown as CheckPermissions,
    );
    await service.findAll(
      { id: "reader" } as Requestor,
      { all: true },
      applicationId,
    );
    expect(paginate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: applicationId
            ? [{ applicationId: { equals: applicationId } }]
            : [],
        },
      }),
    );
  },
);
