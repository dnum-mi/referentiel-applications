import { ForbiddenException, Injectable } from "@nestjs/common";
import { type Prisma, Status } from "@prisma/client";
import { isDeleted } from "src/applications/constants/status-groups";
import { APPLICATION_OUT_OF_SCOPE } from "src/common/utils/application-scope";
import { relationScopeWhere } from "../../relation-scope";
import { PrismaService } from "../../../prisma/prisma.service";
import {
  GraphEdgeDto,
  GraphNodeDto,
  RelationDto,
  RelationGraphDto,
} from "../../application/dto/relation-application.dto";
import type {
  IRelationRepository,
  RelationData,
  RelationEndpoints,
} from "./relation.repository.interface";

@Injectable()
export class RelationRepository implements IRelationRepository {
  constructor(private readonly prisma: PrismaService) {}

  private async assertEndpointsInScope(
    data: RelationData,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    if (!scope) return;
    const ids = new Set([data.applicationSourceId, data.applicationTargetId]);
    if (data.mediationServiceId != null) ids.add(data.mediationServiceId);
    const count = await this.prisma.application.count({
      where: { id: { in: [...ids] }, AND: scope },
    });
    if (count !== ids.size) {
      throw new ForbiddenException(APPLICATION_OUT_OF_SCOPE);
    }
  }

  public async create(
    data: RelationData,
    scope?: Prisma.ApplicationWhereInput,
  ): Promise<RelationDto> {
    await this.assertEndpointsInScope(data, scope);
    return await this.prisma.relation.create({
      data,
      include: {
        sourceApplication: {
          select: { id: true, label: true },
        },
        targetApplication: {
          select: { id: true, label: true },
        },
        mediationService: {
          select: { id: true, label: true },
        },
      },
    });
  }

  public async findAllForApplicationSource(
    applicationId: string,
    scope?: Prisma.ApplicationWhereInput,
  ): Promise<RelationDto[]> {
    return await this.prisma.relation.findMany({
      where: {
        ...relationScopeWhere(scope),
        OR: [
          {
            applicationSourceId: applicationId,
          },
          {
            applicationTargetId: applicationId,
          },
        ],
      },
      include: {
        sourceApplication: {
          select: { id: true, label: true },
        },
        targetApplication: {
          select: { id: true, label: true },
        },
        mediationService: {
          select: { id: true, label: true },
        },
      },
    });
  }

  public async findOne(
    id: string,
    scope?: Prisma.ApplicationWhereInput,
  ): Promise<RelationDto> {
    return await this.prisma.relation.findUnique({
      where: { ...relationScopeWhere(scope), id },
      include: {
        sourceApplication: {
          select: { id: true, label: true },
        },
        targetApplication: {
          select: { id: true, label: true },
        },
        mediationService: {
          select: { id: true, label: true },
        },
      },
    });
  }

  public async update(
    { id, applicationSourceId, applicationTargetId }: RelationEndpoints,
    data: RelationData,
    scope?: Prisma.ApplicationWhereInput,
  ): Promise<RelationDto> {
    await this.assertEndpointsInScope(data, scope);
    return await this.prisma.relation.update({
      where: {
        ...relationScopeWhere(scope),
        id,
        applicationSourceId,
        applicationTargetId,
      },
      data,
      include: {
        sourceApplication: {
          select: { id: true, label: true },
        },
        targetApplication: {
          select: { id: true, label: true },
        },
        mediationService: {
          select: { id: true, label: true },
        },
      },
    });
  }

  public async delete(
    id: string,
    scope?: Prisma.ApplicationWhereInput,
  ): Promise<void> {
    await this.prisma.relation.delete({
      where: { ...relationScopeWhere(scope), id },
    });
  }

  public async getRelationGraph(
    applicationId: string,
    maxDepth: number,
    scope?: Prisma.ApplicationWhereInput,
  ): Promise<RelationGraphDto> {
    const nodesMap = new Map<string, GraphNodeDto>();
    const edgesMap = new Map<string, GraphEdgeDto>();
    const visited = new Set([applicationId]);
    const queue = [{ applicationId, depth: 0 }];

    // Une file parcourt les distances croissantes : un chemin long ne peut
    // plus empêcher l'exploration ultérieure d'un voisin par un chemin court.
    for (let index = 0; index < queue.length; index++) {
      const { applicationId: currentAppId, depth } = queue[index];
      if (depth >= maxDepth) {
        continue;
      }

      const app = await this.prisma.application.findUnique({
        where: { id: currentAppId, AND: scope },
        select: {
          id: true,
          label: true,
          currentStatus: {
            select: {
              status: true,
            },
          },
        },
      });

      if (!app) {
        continue;
      }

      // Le graphe n'exclut que les supprimées : les décommissionnées restent
      // visibles (écart avec RETIRED_STATUSES relevé par l'audit dédup — à
      // arbitrer métier avant tout changement, cf. #2250).
      if (isDeleted(app.currentStatus?.status)) {
        continue;
      }

      this.upsertNode(nodesMap, app.id, app.label, app.currentStatus?.status);

      const relations = await this.findRelationsForApp(currentAppId, scope);

      for (const rel of relations) {
        const nextAppId = this.processRelation(
          rel,
          currentAppId,
          nodesMap,
          edgesMap,
        );
        if (nextAppId !== null && !visited.has(nextAppId)) {
          visited.add(nextAppId);
          queue.push({ applicationId: nextAppId, depth: depth + 1 });
        }
      }
    }

    return {
      nodes: Array.from(nodesMap.values()),
      edges: Array.from(edgesMap.values()),
      rootId: applicationId,
    };
  }

  private findRelationsForApp(
    currentAppId: string,
    scope?: Prisma.ApplicationWhereInput,
  ) {
    return this.prisma.relation.findMany({
      where: {
        ...relationScopeWhere(scope),
        OR: [
          { applicationSourceId: currentAppId },
          { applicationTargetId: currentAppId },
        ],
      },
      include: {
        sourceApplication: {
          select: {
            id: true,
            label: true,
            currentStatus: {
              select: {
                status: true,
              },
            },
          },
        },
        targetApplication: {
          select: {
            id: true,
            label: true,
            currentStatus: {
              select: {
                status: true,
              },
            },
          },
        },
        mediationService: {
          select: {
            id: true,
            label: true,
            currentStatus: {
              select: {
                status: true,
              },
            },
          },
        },
      },
    });
  }

  private upsertNode(
    nodesMap: Map<string, GraphNodeDto>,
    id: string,
    label: string,
    status: Status | undefined,
  ): void {
    if (!nodesMap.has(id)) {
      nodesMap.set(id, { id, label, status });
    }
  }

  /**
   * Met à jour les nœuds et l'arête d'une relation, puis renvoie l'identifiant
   * de l'application voisine à explorer (ou null si la relation est ignorée).
   */
  private processRelation(
    rel: Awaited<ReturnType<RelationRepository["findRelationsForApp"]>>[number],
    currentAppId: string,
    nodesMap: Map<string, GraphNodeDto>,
    edgesMap: Map<string, GraphEdgeDto>,
  ): string | null {
    if (
      isDeleted(rel.sourceApplication.currentStatus?.status) ||
      isDeleted(rel.targetApplication.currentStatus?.status)
    ) {
      return null;
    }

    this.upsertNode(
      nodesMap,
      rel.applicationSourceId,
      rel.sourceApplication.label,
      rel.sourceApplication.currentStatus?.status,
    );
    this.upsertNode(
      nodesMap,
      rel.applicationTargetId,
      rel.targetApplication.label,
      rel.targetApplication.currentStatus?.status,
    );

    const edgeKey = `${rel.id}`;
    if (!edgesMap.has(edgeKey)) {
      edgesMap.set(edgeKey, {
        id: rel.id,
        sourceId: rel.applicationSourceId,
        sourceLabel: rel.sourceApplication.label,
        targetId: rel.applicationTargetId,
        targetLabel: rel.targetApplication.label,
        type: rel.type,
      });
    }

    return rel.applicationSourceId === currentAppId
      ? rel.applicationTargetId
      : rel.applicationSourceId;
  }
}
