import {
  applicationOrganizations,
  subscriberSelect,
  visibleSubscribers,
} from "src/common/utils/application-subscribers";
import { Injectable, Logger } from "@nestjs/common";
import { NotificationType, Prisma, type Metadata } from "@prisma/client";
import isEqual from "lodash/isEqual";
import { BaseService } from "src/common/base.service";
import { NotificationService } from "src/notification/notification.service";
import { PrismaService } from "src/prisma/prisma.service";
import { MetadataTypes } from "../utils/constants.util";
import { MetadataDto, MetadataFiltersDto } from "./dto/metadata.dto";
import { MetadataRepository } from "./infrastructure/metadata.repository";
import { PaginatedResponseDto } from "src/common/dto/paginated-response.dto";
import { translateEnum } from "src/common/utils/enum.utils";
import {
  ALL_ENUM_LABELS,
  ApplicationTypeLabels,
  HomologationStatusLabels,
} from "src/applications/constants/enum-label";

@Injectable()
export class MetadatasService extends BaseService<
  Metadata,
  PrismaService["metadata"]
> {
  constructor(
    protected readonly prisma: PrismaService,
    private readonly metadataRepository: MetadataRepository,
    private readonly notificationService: NotificationService,
  ) {
    super(prisma.metadata, prisma);
  }

  find(
    filters?: MetadataFiltersDto & { applicationId?: string },
  ): Promise<PaginatedResponseDto<MetadataDto>> {
    return this.metadataRepository.findAll(filters);
  }

  getFirstAndLastMetadata(applicationId: string) {
    return this.metadataRepository.findFirstAndLastByApplicationId(
      applicationId,
    );
  }

  public async createMetadata<T = unknown>(options: {
    applicationId?: string;
    createdById: string;
    title: string;
    entity?: string;
    entityId?: string;
    fields?: Record<string, string>;
    type?: keyof typeof MetadataTypes;
    oldData?: T;
    newData?: T;
  }) {
    const {
      applicationId,
      createdById,
      title,
      entity,
      entityId,
      fields = {},
      type = "update",
      oldData,
      newData,
    } = options;

    const extractValue = (obj: unknown, path: string): unknown => {
      return (
        path
          .split(".")
          .reduce<unknown>(
            (acc, key) => (acc as Record<string, unknown>)?.[key],
            obj,
          ) ?? ""
      );
    };

    const formattingValue = (value: unknown): unknown => {
      if (value == null) return value;

      if (typeof value === "boolean") return value ? "Oui" : "Non";
      if (value instanceof Date) return value.toLocaleDateString("fr-FR");
      if (typeof value === "string")
        return ALL_ENUM_LABELS[value] ? ALL_ENUM_LABELS[value] : value;
      if (Array.isArray(value))
        return value.map((item) => formattingValue(item));
      if (typeof value === "object")
        return Object.keys(value).reduce(
          (acc, key) => {
            acc[key] = formattingValue((value as Record<string, unknown>)[key]);
            return acc;
          },
          {} as Record<string, unknown>,
        );

      return value;
    };

    const buildValueMap = (source: unknown) => {
      const result: Record<string, unknown> = {};
      for (const path in fields) {
        const label = fields[path];
        const value = extractValue(source, path);
        if (typeof value === "string" && path === "type" && !entity) {
          result[label] = translateEnum(ApplicationTypeLabels, value);
        } else if (
          typeof value === "string" &&
          path === "homologation_status"
        ) {
          result[label] = translateEnum(HomologationStatusLabels, value);
        } else {
          result[label] = value;
        }
      }
      return result;
    };

    const descriptionLines = [`${MetadataTypes[type].label} ${title}`];
    let changedFieldLabels: string[] = [];

    if (type === "update") {
      const oldValues = oldData ? buildValueMap(oldData) : {};
      const newValues = newData ? buildValueMap(newData) : {};

      const changedOldValues: Record<string, unknown> = {};
      const changedNewValues: Record<string, unknown> = {};

      for (const key in newValues) {
        if (!isEqual(oldValues[key], newValues[key])) {
          changedOldValues[key] = formattingValue(oldValues[key]);
          changedNewValues[key] = formattingValue(newValues[key]);
        }
      }

      if (Object.keys(changedOldValues).length === 0) {
        return null;
      } else {
        changedFieldLabels = Object.keys(changedNewValues);
        descriptionLines.push(
          `Ancienne(s) valeur(s): ${JSON.stringify(changedOldValues)}`,
          `Nouvelle(s) valeur(s): ${JSON.stringify(changedNewValues)}`,
        );
      }
    }

    const prismaData: Prisma.MetadataUncheckedCreateInput = {
      applicationId,
      createdById,
      action: MetadataTypes[type].dbAction,
      description: descriptionLines.join("\n"),
    };

    if (entity && entityId) {
      prismaData[entity] = entityId;
    }
    const created = await this.metadataRepository.create(prismaData);

    if (applicationId && type !== "export") {
      await this.notifyFollowedApplicationSubscribers(
        applicationId,
        createdById,
        descriptionLines[0],
        changedFieldLabels,
      );
    }

    return created;
  }

  /**
   * Notifie en temps réel les abonnés d'une application dès qu'une métadonnée la concernant
   * est créée (mise à jour de la fiche, d'un acteur, d'une conformité, d'un statut, etc.),
   * hors exports qui ne changent pas les données —
   * c'est le même signal que celui agrégé par le digest email quotidien (#2280).
   */
  async notifyFollowedApplicationSubscribers(
    applicationId: string,
    authorId: string,
    changeSummary: string,
    changedFieldLabels: string[] = [],
  ) {
    try {
      const application = await this.prisma.application.findUnique({
        where: { id: applicationId },
        select: {
          label: true,
          ...applicationOrganizations,
          subscribers: { select: subscriberSelect },
        },
      });
      if (!application) return;

      const subscriberIds = visibleSubscribers(application)
        .map((subscriber) => subscriber.id)
        .filter((id) => id !== authorId);
      if (subscriberIds.length === 0) return;

      const author = await this.prisma.user.findUnique({
        where: { id: authorId },
        select: { email: true },
      });

      const fieldsSuffix =
        changedFieldLabels.length > 0
          ? ` (${changedFieldLabels.join(", ")})`
          : "";
      const message = `${changeSummary}${fieldsSuffix} sur ${application.label}${author?.email ? ` par ${author.email}` : ""}.`;

      await this.notificationService.createForUsers(
        subscriberIds,
        NotificationType.application_followed_changed,
        message,
        { link: `/applications/${applicationId}`, applicationId },
      );
    } catch (error) {
      Logger.error(
        `Échec de notification des abonnés de l'application ${applicationId}`,
        error,
      );
    }
  }
}
