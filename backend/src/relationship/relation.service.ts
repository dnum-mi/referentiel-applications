import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  RelationApplicationDto,
  RelationGraphDto,
  RelationDto,
  UpdateRelationDto,
} from "./application/dto/relation-application.dto";
import { IRelationRepository } from "./infrastructure/repository/relation.repository.interface";
import { MetadatasService } from "src/metadatas/metadatas.service";
import { RelationType } from "@prisma/client";
import { normalizeCorrelationPair } from "./correlation/correlation-pair.util";
const RELATION_NOT_FOUND = {
  code: "RELATION_NOT_FOUND",
  message: "Relation not found.",
};

function relationData(
  applicationSourceId: string,
  dto: RelationApplicationDto,
) {
  const { applicationTargetId, type, mediationServiceId } = dto;
  const pair =
    type === RelationType.is_correlated_with
      ? normalizeCorrelationPair(applicationSourceId, applicationTargetId)
      : { applicationSourceId, applicationTargetId };
  return { ...pair, type, mediationServiceId };
}

@Injectable()
export class RelationService {
  constructor(
    @Inject("IRelationRepository")
    private readonly relationRepository: IRelationRepository,
    private readonly metadataService: MetadatasService,
  ) {}

  async create(
    applicationSourceId: string,
    dto: RelationApplicationDto,
    requestorId: string,
  ): Promise<RelationDto> {
    const createdRelation = await this.relationRepository.create(
      relationData(applicationSourceId, dto),
    );
    await this.metadataService.createMetadata({
      applicationId: createdRelation.sourceApplication.id,
      createdById: requestorId,
      title: `de la relation avec ${createdRelation.targetApplication.label}`,
      type: "add",
    });
    await this.metadataService.createMetadata({
      applicationId: createdRelation.targetApplication.id,
      createdById: requestorId,
      title: `de la relation avec ${createdRelation.sourceApplication.label}`,
      type: "add",
    });

    return createdRelation;
  }

  async findAllForApplicationSource(
    applicationSourceId: string,
  ): Promise<RelationDto[]> {
    return this.relationRepository.findAllForApplicationSource(
      applicationSourceId,
    );
  }

  async findOne(id: string, applicationId?: string): Promise<RelationDto> {
    const relation = await this.relationRepository.findOne(id);
    if (!relation) {
      throw new NotFoundException(RELATION_NOT_FOUND);
    }
    // Scoping (#2367) : quand l'appel vient d'une route `/applications/:applicationId/relations`,
    // la relation doit impliquer cette application (comme source OU cible). Sans ce contrôle, un
    // utilisateur autorisé sur A pouvait lire/modifier/supprimer une relation entre X et Y par son
    // seul id. On répond 404 (et non 403) pour ne pas divulguer l'existence de la relation.
    if (
      applicationId &&
      relation.sourceApplication.id !== applicationId &&
      relation.targetApplication.id !== applicationId
    ) {
      throw new NotFoundException(RELATION_NOT_FOUND);
    }
    return relation;
  }

  async update(
    id: string,
    applicationId: string,
    dto: UpdateRelationDto,
    requestorId: string,
  ): Promise<RelationDto> {
    const oldRelation = await this.findOne(id, applicationId);
    const { applicationSourceId, applicationTargetId } = dto;
    if (applicationSourceId != null) {
      const endpoints = [applicationSourceId, applicationTargetId];
      if (
        dto.type !== RelationType.in_replacement_of ||
        applicationSourceId === applicationTargetId ||
        !endpoints.includes(applicationId) ||
        !endpoints.includes(oldRelation.applicationSourceId)
      ) {
        throw new BadRequestException({
          code: "INVALID_REPLACEMENT",
          message: "Invalid replacement endpoints.",
        });
      }
    }
    const updated = await this.relationRepository.update(
      oldRelation,
      relationData(applicationSourceId ?? oldRelation.applicationSourceId, dto),
    );

    await this.metadataService.createMetadata({
      applicationId: updated.sourceApplication.id,
      createdById: requestorId,
      title: `de la relation avec ${updated.targetApplication.label}`,
      fields: {
        "sourceApplication.label": "application source",
        "targetApplication.label": "application visée",
        type: "type",
      },
      newData: updated,
      oldData: oldRelation,
    });

    await this.metadataService.createMetadata({
      applicationId: updated.targetApplication.id,
      createdById: requestorId,
      title: `de la relation avec ${updated.sourceApplication.label}`,
      fields: {
        "sourceApplication.label": "application source",
        "targetApplication.label": "application visée",
        type: "type",
      },
      newData: updated,
      oldData: oldRelation,
    });

    return updated;
  }

  async delete(
    id: string,
    applicationId: string,
    requestorId: string,
  ): Promise<void> {
    const deletedRelation = await this.findOne(id, applicationId);

    await this.metadataService.createMetadata({
      applicationId: deletedRelation.sourceApplication.id,
      createdById: requestorId,
      title: `de la relation avec ${deletedRelation.targetApplication.label}`,
      type: "delete",
    });
    await this.metadataService.createMetadata({
      applicationId: deletedRelation.targetApplication.id,
      createdById: requestorId,
      title: `de la relation avec ${deletedRelation.sourceApplication.label}`,
      type: "delete",
    });

    return this.relationRepository.delete(id);
  }

  async getRelationGraph(
    applicationId: string,
    maxDepth: number,
  ): Promise<RelationGraphDto> {
    return this.relationRepository.getRelationGraph(applicationId, maxDepth);
  }
}
