import type { Requestor } from "src/user/entities/user.entity";
import { applicationScopeWhere } from "src/common/utils/application-scope";
import { APPLICATION_NOT_FOUND } from "src/common/http/error-responses";
import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { MetadatasService } from "src/metadatas/metadatas.service";
import { PrismaService } from "src/prisma/prisma.service";
import { ApplicationService } from "src/applications/application.service";
import { BaseService } from "../common/base.service";
import { Compliance } from "./entities/compliance.entity";
import { ServiceOptions } from "src/common/utils/types";
import { CreateComplianceDto } from "./dto/create-compliance.dto";
import { UpdateComplianceDto } from "./dto/update-compliance.dto";
import { calculateEcoIndexMetricsFromUrl } from "./utils/ecoindex.utils";
import { EcoIndexUnavailableException } from "./errors/ecoindex-unavailable.exception";

@Injectable()
export class CompliancesService extends BaseService<
  Compliance,
  PrismaService["compliance"]
> {
  constructor(
    prisma: PrismaService,
    metadataService: MetadatasService,
    applicationService: ApplicationService,
  ) {
    super(prisma.compliance, prisma, metadataService, applicationService);
  }

  count(requestor: Requestor): Promise<number> {
    return this.model.count({
      where: { application: applicationScopeWhere(requestor) },
    });
  }

  async findByApplicationId(applicationId: string): Promise<Compliance | null> {
    return this.model.findFirst({ where: { applicationId } });
  }

  async createOrUpdateByApplicationId(
    applicationId: string,
    data: CreateComplianceDto | UpdateComplianceDto,
    options?: ServiceOptions<Compliance, PrismaService["compliance"]>,
  ): Promise<Compliance> {
    const applicationExists = await this.hasApplication(applicationId);

    if (!applicationExists) {
      throw new NotFoundException(APPLICATION_NOT_FOUND);
    }

    const existing = await this.findByApplicationId(applicationId);
    if (existing) {
      return await this.updateConformites(existing, data, options);
    }

    return super.create(
      {
        ...data,
        applicationId,
      },
      options,
    );
  }

  private async hasApplication(applicationId: string): Promise<boolean> {
    const application = await this.prisma.application.findUnique({
      where: { id: applicationId },
      select: { id: true },
    });
    return Boolean(application);
  }

  updateConformites(
    existing: Compliance,
    data: CreateComplianceDto | UpdateComplianceDto,
    options?: ServiceOptions<Compliance, PrismaService["compliance"]>,
  ): Promise<Compliance> {
    // #2440 : `data` vient d'un PATCH (UpdateComplianceDto est un PartialType) — un champ
    // absent du body vaut `undefined` ici, à ne pas confondre avec une URL explicitement vidée.
    // Sans le `hasOwnProperty`, modifier n'importe quelle autre section (ex: homologation) sans
    // toucher à l'URL EcoIndex réinitialisait silencieusement le score déjà calculé.
    const hasUpdatedUrl =
      Object.prototype.hasOwnProperty.call(data, "eco_index_target_url") &&
      existing.eco_index_target_url !== data.eco_index_target_url;
    if (hasUpdatedUrl) {
      return this.update(
        existing.id,
        {
          ...data,
          eco_index_score: null,
          eco_index_ges: null,
          eco_index_water: null,
          eco_index_last_calculated_at: null,
        },
        options,
      );
    }
    return this.update(existing.id, data, options);
  }

  async calculateAndStoreLatestEcoIndex(
    applicationId: string,
  ): Promise<Compliance> {
    const complianceRecord = await this.prisma.compliance.findUnique({
      where: { applicationId },
      select: {
        id: true,
        eco_index_target_url: true,
        eco_index_target_revision: true,
      },
    });
    const targetUrl = complianceRecord?.eco_index_target_url;

    if (!targetUrl?.startsWith("http")) {
      throw new NotFoundException({
        code: "ECOINDEX_TARGET_REQUIRED",
        message: "Set a valid EcoIndex target URL before starting the scan.",
      });
    }

    // #2292 : l'utilitaire relaie l'erreur brute du site cible (délai dépassé, statut HTTP,
    // redirection refusée) ; sans ce garde-fou elle sortait en 500 avec son message technique.
    let metrics: Awaited<ReturnType<typeof calculateEcoIndexMetricsFromUrl>>;
    try {
      metrics = await calculateEcoIndexMetricsFromUrl(targetUrl);
    } catch (error) {
      // Une URL refusée par le contrôle anti-SSRF est une saisie invalide, pas une panne tierce.
      if (error instanceof HttpException) throw error;
      throw new EcoIndexUnavailableException(error);
    }
    const { score, ges, water, calculatedAt } = metrics;

    const data = {
      eco_index_score: score,
      eco_index_ges: ges,
      eco_index_water: water,
      eco_index_last_calculated_at: calculatedAt,
    };
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.compliance.updateMany({
        where: {
          id: complianceRecord.id,
          eco_index_target_url: targetUrl,
          eco_index_target_revision: complianceRecord.eco_index_target_revision,
        },
        data,
      });
      if (count === 0) {
        throw new ConflictException({
          code: "ECOINDEX_TARGET_CHANGED",
          message:
            "The target changed during the scan. Check the URL and retry.",
        });
      }
      return tx.compliance.findUniqueOrThrow({
        where: { id: complianceRecord.id },
      });
    }) as unknown as Promise<Compliance>;
  }
}
