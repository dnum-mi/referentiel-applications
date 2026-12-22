import { APPLICATION_OUT_OF_SCOPE } from "src/common/utils/application-scope";
import { ForbiddenException, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import {
  CreateDataApplicationDto,
  CreateDataExposureDto,
} from "../dto/create-data-application.dto";
import { CreateDataDescriptionDto } from "../dto/create-data-description.dto";
import { IDataCatalogRepository } from "./data-catalog.repository.interface";

function buildDataApplicationOrderBy(
  sortBy: string | undefined,
  order: "asc" | "desc",
): Prisma.DataApplicationOrderByWithRelationInput {
  switch (sortBy) {
    case "family":
      // Une donnée peut appartenir à plusieurs familles : pas de valeur unique à trier
      // alphabétiquement, on trie par nombre de familles (même approche que "tags").
      return { dataDescription: { families: { _count: order } } };
    case "sensibility":
      return { sensibility: { label: order } };
    case "openDataStatus":
      return { openDataStatus: order };
    case "isReference":
      return { isReference: order };
    case "tags":
      return { dataDescription: { tags: { _count: order } } };
    case "name":
    default:
      return { dataDescription: { name: order } };
  }
}

@Injectable()
export class DataCatalogPrismaRepository implements IDataCatalogRepository {
  constructor(private readonly prisma: PrismaService) {}

  private descriptionInclude(scope?: Prisma.ApplicationWhereInput) {
    return {
      families: true,
      tags: true,
      applicationsSource: { where: scope, select: { id: true, label: true } },
    };
  }

  // =====================================================
  // DATA DESCRIPTION
  // =====================================================

  // Les descriptions sont partagées. Une écriture ne doit ni ajouter une
  // source inaccessible ni effacer un lien masqué par la lecture filtrée.
  private async checkSources(
    scope: Prisma.ApplicationWhereInput | undefined,
    sources?: string[],
    descriptionId?: string,
  ) {
    if (!scope) return;
    if (sources?.length) {
      const ids = [...new Set(sources)];
      const count = await this.prisma.application.count({
        where: { ...scope, id: { in: ids } },
      });
      if (count !== ids.length)
        throw new ForbiddenException(APPLICATION_OUT_OF_SCOPE);
    }
    if (descriptionId) {
      const hidden = await this.prisma.dataDescription.findFirst({
        where: {
          id: descriptionId,
          OR: [
            { applicationsSource: { some: { NOT: scope } } },
            { dataApplications: { some: { application: { NOT: scope } } } },
          ],
        },
        select: { id: true },
      });
      if (hidden) throw new ForbiddenException(APPLICATION_OUT_OF_SCOPE);
    }
  }

  async createDescription(
    dto: CreateDataDescriptionDto,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    await this.checkSources(scope, dto.applicationSourceIds);
    return this.prisma.dataDescription.create({
      data: {
        name: dto.name,
        description: dto.description,
        officialUrl: dto.officialUrl,
        families: dto.familyIds
          ? {
              connect: dto.familyIds.map((id: string) => ({ id })),
            }
          : undefined,
        tags: dto.tagIds
          ? {
              connect: dto.tagIds.map((id: string) => ({ id })),
            }
          : undefined,
        applicationsSource: dto.applicationSourceIds
          ? {
              connect: dto.applicationSourceIds.map((id: string) => ({ id })),
            }
          : undefined,
      },
      include: this.descriptionInclude(scope),
    });
  }

  async findAllDescriptions(
    page: number,
    pageSize: number,
    name?: string,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    return this.prisma.dataDescription.findMany({
      skip: page * pageSize,
      take: pageSize,
      where: name
        ? { name: { contains: name, mode: "insensitive" } }
        : undefined,
      include: this.descriptionInclude(scope),
      orderBy: {
        name: "asc",
      },
    });
  }

  async findDescriptionById(id: string, scope?: Prisma.ApplicationWhereInput) {
    return this.prisma.dataDescription.findUnique({
      where: { id },
      include: {
        ...this.descriptionInclude(scope),
        dataApplications: {
          where: { application: scope },
          include: {
            application: {
              select: { id: true, label: true },
            },
          },
        },
      },
    });
  }

  async updateDescription(
    id: string,
    dto: Partial<CreateDataDescriptionDto>,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    await this.checkSources(scope, dto.applicationSourceIds, id);
    return this.prisma.dataDescription.update({
      where: { id },
      data: {
        name: dto.name,
        description: dto.description,
        officialUrl: dto.officialUrl,
        families: dto.familyIds
          ? {
              set: [],
              connect: dto.familyIds.map((id: string) => ({ id })),
            }
          : undefined,
        tags: dto.tagIds
          ? {
              set: [],
              connect: dto.tagIds.map((id: string) => ({ id })),
            }
          : undefined,
        applicationsSource: dto.applicationSourceIds
          ? {
              set: [],
              connect: dto.applicationSourceIds.map((id: string) => ({ id })),
            }
          : undefined,
      },
      include: this.descriptionInclude(scope),
    });
  }

  async deleteDescription(id: string, scope?: Prisma.ApplicationWhereInput) {
    await this.checkSources(scope, undefined, id);
    await this.prisma.dataDescription.delete({
      where: { id },
    });
  }

  async findOneApplicationData(
    applicationId: string,
    dataApplicationId: string,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    return this.prisma.dataApplication.findFirst({
      where: {
        id: dataApplicationId,
        applicationId,
      },
      include: {
        sensibility: true,
        exposures: true,
        dataDescription: {
          include: {
            ...this.descriptionInclude(scope),
            dataApplications: {
              where: { application: scope },
              include: {
                sensibility: true,
                exposures: true,
                application: {
                  select: {
                    id: true,
                    label: true,
                  },
                },
              },
            },
          },
        },
      },
    });
  }

  async findByApplicationId(
    applicationId: string,
    page: number,
    pageSize: number,
    order: "asc" | "desc" = "asc",
    sortBy?: string,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    return this.prisma.dataApplication.paginate({
      where: { applicationId },
      include: this.applicationDataInclude(scope),
      orderBy: buildDataApplicationOrderBy(sortBy, order),
      page,
      pageSize,
    });
  }

  private applicationDataInclude(scope?: Prisma.ApplicationWhereInput) {
    return {
      dataDescription: {
        include: this.descriptionInclude(scope),
      },
      sensibility: true,
      exposures: true,
    };
  }

  async createApplicationData(
    applicationId: string,
    dto: CreateDataApplicationDto,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    return this.prisma.dataApplication.create({
      data: {
        applicationId,
        dataDescriptionId: dto.dataDescriptionId,
        sensibilityId: dto.sensibilityId,
        example: dto.example,
        openDataStatus: dto.openDataStatus,
        isReference: dto.isReference,
        businessUsage: dto.businessUsage,
        documentationUrl: dto.documentationUrl,
        volumetry: dto.volumetry,
        monthlyVolumetry: dto.monthlyVolumetry,
        updateFrequency: dto.updateFrequency,
        conservation: dto.conservation,
      },
      include: this.applicationDataInclude(scope),
    });
  }

  async updateApplicationData(
    applicationId: string,
    dataApplicationId: string,
    dto: Partial<CreateDataApplicationDto>,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    const result = await this.prisma.dataApplication.updateMany({
      where: { id: dataApplicationId, applicationId },
      data: {
        dataDescriptionId: dto.dataDescriptionId,
        sensibilityId: dto.sensibilityId,
        example: dto.example,
        openDataStatus: dto.openDataStatus,
        isReference: dto.isReference,
        businessUsage: dto.businessUsage,
        documentationUrl: dto.documentationUrl,
        volumetry: dto.volumetry,
        monthlyVolumetry: dto.monthlyVolumetry,
        updateFrequency: dto.updateFrequency,
        conservation: dto.conservation,
      },
    });

    if (result.count === 0) return null;

    return this.prisma.dataApplication.findUnique({
      where: { id: dataApplicationId },
      include: this.applicationDataInclude(scope),
    });
  }

  async deleteApplicationData(
    applicationId: string,
    dataApplicationId: string,
  ) {
    const result = await this.prisma.dataApplication.deleteMany({
      where: { id: dataApplicationId, applicationId },
    });

    return result.count > 0;
  }

  // =====================================================
  // DATA EXPOSURE
  // =====================================================

  async createExposure(
    applicationId: string,
    dataApplicationId: string,
    dto: CreateDataExposureDto,
  ) {
    const owner = await this.prisma.dataApplication.findFirst({
      where: { id: dataApplicationId, applicationId },
      select: { id: true },
    });
    if (!owner) return null;

    return this.prisma.dataExposure.create({
      data: {
        applicationDataId: dataApplicationId,
        type: dto.type,
        url: dto.url,
        endpoint: dto.endpoint,
        format: dto.format,
        swaggerUrl: dto.swaggerUrl,
        authenticationType: dto.authenticationType,
      },
    });
  }

  async updateExposure(
    applicationId: string,
    dataApplicationId: string,
    exposureId: string,
    dto: Partial<CreateDataExposureDto>,
  ) {
    const result = await this.prisma.dataExposure.updateMany({
      where: {
        id: exposureId,
        applicationDataId: dataApplicationId,
        dataApplication: { applicationId },
      },
      data: {
        type: dto.type,
        url: dto.url,
        endpoint: dto.endpoint,
        format: dto.format,
        swaggerUrl: dto.swaggerUrl,
        authenticationType: dto.authenticationType,
      },
    });

    if (result.count === 0) return null;

    return this.prisma.dataExposure.findUnique({ where: { id: exposureId } });
  }

  async deleteExposure(
    applicationId: string,
    dataApplicationId: string,
    exposureId: string,
  ) {
    const result = await this.prisma.dataExposure.deleteMany({
      where: {
        id: exposureId,
        applicationDataId: dataApplicationId,
        dataApplication: { applicationId },
      },
    });

    return result.count > 0;
  }
}
