import { Injectable, Inject, NotFoundException } from "@nestjs/common";
import { MetadatasService } from "../metadatas/metadatas.service";
import { MetadataAction, type Prisma } from "@prisma/client";
import {
  IDataCatalogRepository,
  IDataCatalogRepositoryToken,
} from "./infrastructure/data-catalog.repository.interface";
import {
  CreateDataApplicationDto,
  CreateDataExposureDto,
} from "./dto/create-data-application.dto";
import { CreateDataDescriptionDto } from "./dto/create-data-description.dto";
const APPLICATION_DATA_NOT_FOUND = {
  code: "APPLICATION_DATA_NOT_FOUND",
  message: "Application data not found.",
};
const DATA_EXPOSURE_NOT_FOUND = {
  code: "DATA_EXPOSURE_NOT_FOUND",
  message: "Data exposure not found.",
};

@Injectable()
export class DataCatalogService {
  constructor(
    @Inject(IDataCatalogRepositoryToken)
    private readonly repository: IDataCatalogRepository,
    private readonly metadataService: MetadatasService,
  ) {}

  // =====================================================
  // DATA DESCRIPTION
  // =====================================================

  async createDescription(
    dto: CreateDataDescriptionDto,
    userId: string,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    const description = await this.repository.createDescription(dto, scope);

    await this.metadataService.create({
      action: MetadataAction.add,
      description: `Création data description: ${dto.name}`,
      createdById: userId,
      dataDescriptionId: description.id,
    });

    return description;
  }

  async findAllDescriptions(
    page: number,
    pageSize: number,
    name?: string,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    return this.repository.findAllDescriptions(page, pageSize, name, scope);
  }

  async findDescriptionById(id: string, scope?: Prisma.ApplicationWhereInput) {
    return this.repository.findDescriptionById(id, scope);
  }

  async updateDescription(
    id: string,
    dto: Partial<CreateDataDescriptionDto>,
    userId: string,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    const updated = await this.repository.updateDescription(id, dto, scope);

    await this.metadataService.create({
      action: MetadataAction.update,
      description: `Update data description ${id}`,
      createdById: userId,
      dataDescriptionId: id,
    });

    return updated;
  }

  async deleteDescription(
    id: string,
    userId: string,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    await this.repository.deleteDescription(id, scope);

    await this.metadataService.create({
      action: MetadataAction.delete,
      description: `Delete data description ${id}`,
      createdById: userId,
    });
  }

  // =====================================================
  // APPLICATION DATA
  // =====================================================

  async findOneApplicationData(
    applicationId: string,
    dataApplicationId: string,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    const result = await this.repository.findOneApplicationData(
      applicationId,
      dataApplicationId,
      scope,
    );
    if (!result) throw new NotFoundException(APPLICATION_DATA_NOT_FOUND);
    return result;
  }

  async findByApplication(
    applicationId: string,
    page: number,
    pageSize: number,
    order?: "asc" | "desc",
    sortBy?: string,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    return this.repository.findByApplicationId(
      applicationId,
      page,
      pageSize,
      order,
      sortBy,
      scope,
    );
  }

  async createApplicationData(
    applicationId: string,
    dto: CreateDataApplicationDto,
    userId: string,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    const created = await this.repository.createApplicationData(
      applicationId,
      dto,
      scope,
    );

    await this.metadataService.create({
      action: MetadataAction.add,
      description: `Ajout donnée applicative: ${dto.dataDescriptionId}`,
      createdById: userId,
      applicationId,
      dataApplicationId: created.id,
    });

    return created;
  }

  async updateApplicationData(
    applicationId: string,
    dataApplicationId: string,
    dto: Partial<CreateDataApplicationDto>,
    userId: string,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    const updated = await this.repository.updateApplicationData(
      applicationId,
      dataApplicationId,
      dto,
      scope,
    );
    if (!updated) throw new NotFoundException(APPLICATION_DATA_NOT_FOUND);

    await this.metadataService.create({
      action: MetadataAction.update,
      description: `Update donnée applicative ${dataApplicationId}`,
      createdById: userId,
      applicationId,
      dataApplicationId,
    });

    return updated;
  }

  async deleteApplicationData(
    applicationId: string,
    dataApplicationId: string,
    userId: string,
  ) {
    const deleted = await this.repository.deleteApplicationData(
      applicationId,
      dataApplicationId,
    );
    if (!deleted) throw new NotFoundException(APPLICATION_DATA_NOT_FOUND);

    await this.metadataService.create({
      action: MetadataAction.delete,
      description: `Delete donnée applicative ${dataApplicationId}`,
      createdById: userId,
      applicationId,
    });
  }

  // =====================================================
  // DATA EXPOSURE
  // =====================================================

  async createExposure(
    applicationId: string,
    dataApplicationId: string,
    dto: CreateDataExposureDto,
    userId: string,
  ) {
    const created = await this.repository.createExposure(
      applicationId,
      dataApplicationId,
      dto,
    );
    if (!created) throw new NotFoundException(APPLICATION_DATA_NOT_FOUND);

    await this.metadataService.create({
      action: MetadataAction.add,
      description: `Ajout exposition sur la donnée applicative ${dataApplicationId}`,
      createdById: userId,
      applicationId,
      dataApplicationId,
    });

    return created;
  }

  async updateExposure(
    applicationId: string,
    dataApplicationId: string,
    exposureId: string,
    dto: Partial<CreateDataExposureDto>,
    userId: string,
  ) {
    const updated = await this.repository.updateExposure(
      applicationId,
      dataApplicationId,
      exposureId,
      dto,
    );
    if (!updated) throw new NotFoundException(DATA_EXPOSURE_NOT_FOUND);

    await this.metadataService.create({
      action: MetadataAction.update,
      description: `Update exposition ${exposureId}`,
      createdById: userId,
      applicationId,
      dataApplicationId,
    });

    return updated;
  }

  async deleteExposure(
    applicationId: string,
    dataApplicationId: string,
    exposureId: string,
    userId: string,
  ) {
    const deleted = await this.repository.deleteExposure(
      applicationId,
      dataApplicationId,
      exposureId,
    );
    if (!deleted) throw new NotFoundException(DATA_EXPOSURE_NOT_FOUND);

    await this.metadataService.create({
      action: MetadataAction.delete,
      description: `Delete exposition ${exposureId}`,
      createdById: userId,
      applicationId,
      dataApplicationId,
    });
  }
}
