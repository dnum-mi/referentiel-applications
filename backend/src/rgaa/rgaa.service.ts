import { APPLICATION_NOT_FOUND } from "src/common/http/error-responses";
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { BaseService } from "src/common/base.service";
import { MetadatasService } from "src/metadatas/metadatas.service";
import { PrismaService } from "src/prisma/prisma.service";
import { CreateRgaaComplianceDto } from "./dto/rgaa-compliance.dto";
import { RgaaCompliance } from "./entities/rgaa-compliance.entity";
import { ServiceOptions } from "src/common/utils/types";
import { ApplicationService } from "src/applications/application.service";
const RGAA_URL_DUPLICATE = {
  code: "RGAA_URL_DUPLICATE",
  message:
    "An RGAA assessment already exists for this service URL on this application.",
};
const RGAA_NOT_FOUND = {
  code: "RGAA_NOT_FOUND",
  message: "RGAA assessment not found.",
};

@Injectable()
export class RgaaService extends BaseService<
  RgaaCompliance,
  PrismaService["rgaaCompliance"]
> {
  constructor(
    readonly prisma: PrismaService,
    metadataService: MetadatasService,
    applicationService: ApplicationService,
  ) {
    super(prisma.rgaaCompliance, prisma, metadataService, applicationService);
  }

  async findAllByApplicationId(
    applicationId: string,
  ): Promise<RgaaCompliance[]> {
    return this.prisma.rgaaCompliance.findMany({
      where: { applicationId },
      orderBy: { service_url: "asc" },
    }) as unknown as Promise<RgaaCompliance[]>;
  }

  async createRgaa(
    applicationId: string,
    dto: CreateRgaaComplianceDto,
    options?: ServiceOptions<RgaaCompliance, PrismaService["rgaaCompliance"]>,
  ): Promise<RgaaCompliance> {
    const applicationExists = await this.prisma.application.findUnique({
      where: { id: applicationId },
      select: { id: true },
    });
    if (!applicationExists) {
      throw new NotFoundException(APPLICATION_NOT_FOUND);
    }

    if (dto.service_url) {
      const existing = await this.prisma.rgaaCompliance.findUnique({
        where: {
          applicationId_service_url: {
            applicationId,
            service_url: dto.service_url,
          },
        },
      });
      if (existing) {
        throw new ConflictException(RGAA_URL_DUPLICATE);
      }
    }

    return super.create({ ...dto, applicationId }, options);
  }

  async updateRgaa(
    id: string,
    applicationId: string,
    dto: Partial<CreateRgaaComplianceDto>,
    options?: ServiceOptions<RgaaCompliance, PrismaService["rgaaCompliance"]>,
  ): Promise<RgaaCompliance> {
    const existing = await this.prisma.rgaaCompliance.findUnique({
      where: { id },
    });
    if (existing?.applicationId !== applicationId) {
      throw new NotFoundException(RGAA_NOT_FOUND);
    }

    if (dto.service_url && dto.service_url !== existing.service_url) {
      const conflict = await this.prisma.rgaaCompliance.findUnique({
        where: {
          applicationId_service_url: {
            applicationId,
            service_url: dto.service_url,
          },
        },
      });
      if (conflict) {
        throw new ConflictException(RGAA_URL_DUPLICATE);
      }
    }

    return super.update(id, dto, options);
  }

  async deleteRgaa(
    id: string,
    applicationId: string,
    options?: ServiceOptions<RgaaCompliance, PrismaService["rgaaCompliance"]>,
  ): Promise<void> {
    const existing = await this.prisma.rgaaCompliance.findUnique({
      where: { id },
    });
    if (existing?.applicationId !== applicationId) {
      throw new NotFoundException(RGAA_NOT_FOUND);
    }
    await super.delete(id, options);
  }
}
