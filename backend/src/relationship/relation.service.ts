import type { Requestor } from "src/user/entities/user.entity";
import { applicationScopeWhere } from "src/common/utils/application-scope";
import { relationAddMetadata } from "./relation-add-metadata";
import { forEachInSeries } from "src/common/utils/for-each-in-series";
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
    requestor: Requestor,
  ): Promise<RelationDto> {
    const createdRelation = await this.relationRepository.create(
      relationData(applicationSourceId, dto),
      applicationScopeWhere(requestor),
    );
    const entries = relationAddMetadata(createdRelation, requestor.id);
    await forEachInSeries(entries, (entry) =>
      this.metadataService.createMetadata(entry),
    );

    return createdRelation;
  }

  async findAllForApplicationSource(
    applicationSourceId: string,
    requestor: Requestor,
  ): Promise<RelationDto[]> {
    return this.relationRepository.findAllForApplicationSource(
      applicationSourceId,
      applicationScopeWhere(requestor),
    );
  }

  async findOne(
    id: string,
    applicationId: string,
    requestor: Requestor,
  ): Promise<RelationDto> {
    const relation = await this.relationRepository.findOne(
      id,
      applicationScopeWhere(requestor),
    );
    if (!relation) {
      throw new NotFoundException(RELATION_NOT_FOUND);
    }
    // Scoping (#2367) : quand l'appel vient d'une route `/applications/:applicationId/relations`,
    // la relation doit impliquer cette application (comme source OU cible). Sans ce contrôle, un
    // utilisateur autorisé sur A pouvait lire/modifier/supprimer une relation entre X et Y par son
    // seul id. On répond 404 (et non 403) pour ne pas divulguer l'existence de la relation.
    if (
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
    requestor: Requestor,
  ): Promise<RelationDto> {
    const oldRelation = await this.findOne(id, applicationId, requestor);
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
      applicationScopeWhere(requestor),
    );

    await this.metadataService.createMetadata({
      applicationId: updated.sourceApplication.id,
      createdById: requestor.id,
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
      createdById: requestor.id,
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
    requestor: Requestor,
  ): Promise<void> {
    const deletedRelation = await this.findOne(id, applicationId, requestor);

    await this.metadataService.createMetadata({
      applicationId: deletedRelation.sourceApplication.id,
      createdById: requestor.id,
      title: `de la relation avec ${deletedRelation.targetApplication.label}`,
      type: "delete",
    });
    await this.metadataService.createMetadata({
      applicationId: deletedRelation.targetApplication.id,
      createdById: requestor.id,
      title: `de la relation avec ${deletedRelation.sourceApplication.label}`,
      type: "delete",
    });

    return this.relationRepository.delete(id, applicationScopeWhere(requestor));
  }

  async getRelationGraph(
    applicationId: string,
    maxDepth: number,
    requestor: Requestor,
  ): Promise<RelationGraphDto> {
    return this.relationRepository.getRelationGraph(
      applicationId,
      maxDepth,
      applicationScopeWhere(requestor),
    );
  }
}
