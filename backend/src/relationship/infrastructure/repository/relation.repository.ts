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
    const empty = { nodes: [], edges: [], rootId: applicationId };
    if (maxDepth <= 0) return empty;
    const root = await this.prisma.application.findUnique({
      where: { id: applicationId, AND: scope },
      select: {
        id: true,
        label: true,
        currentStatus: { select: { status: true } },
      },
    });
    // Les applications décommissionnées restent visibles tant qu'elles ne
    // sont pas supprimées, comme dans le reste du graphe (#2250).
    if (!root || isDeleted(root.currentStatus?.status)) return empty;
    this.upsertNode(nodesMap, root.id, root.label, root.currentStatus?.status);

    // Une lecture par niveau conserve le plus court chemin, quel que soit
    // l’ordre des relations. Les extrémités fournissent déjà les états.
    const visited = new Set([applicationId]);
    const expand = async (level: Set<string>, depth: number): Promise<void> => {
      if (level.size === 0 || depth >= maxDepth) return;
      const relations = await this.findRelationsForLevel([...level], scope);
      const next = new Set<string>();
      for (const relation of relations) {
        const neighbor = this.processRelation(
          relation,
          level,
          nodesMap,
          edgesMap,
        );
        if (neighbor !== null && !visited.has(neighbor)) {
          visited.add(neighbor);
          next.add(neighbor);
        }
      }
      await expand(next, depth + 1);
    };
    await expand(new Set([applicationId]), 0);

    return {
      nodes: Array.from(nodesMap.values()),
      edges: Array.from(edgesMap.values()),
      rootId: applicationId,
    };
  }

  private findRelationsForLevel(
    applicationIds: string[],
    scope?: Prisma.ApplicationWhereInput,
  ) {
    return this.prisma.relation.findMany({
      where: {
        ...relationScopeWhere(scope),
        OR: [
          { applicationSourceId: { in: applicationIds } },
          { applicationTargetId: { in: applicationIds } },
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
    rel: Awaited<
      ReturnType<RelationRepository["findRelationsForLevel"]>
    >[number],
    level: ReadonlySet<string>,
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

    return level.has(rel.applicationSourceId)
      ? rel.applicationTargetId
      : rel.applicationSourceId;
  }
}
