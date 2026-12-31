import type { Prisma } from "@prisma/client";
import type {
  RelationApplicationDto,
  RelationDto,
  RelationGraphDto,
} from "../../application/dto/relation-application.dto";

export type RelationData = RelationApplicationDto & {
  applicationSourceId: string;
};
export type RelationEndpoints = Pick<
  RelationDto,
  "id" | "applicationSourceId" | "applicationTargetId"
>;

export interface IRelationRepository {
  create: (
    data: RelationData,
    scope?: Prisma.ApplicationWhereInput,
  ) => Promise<RelationDto>;
  findAllForApplicationSource: (
    applicationSourceId: string,
    scope?: Prisma.ApplicationWhereInput,
  ) => Promise<RelationDto[]>;
  findOne: (
    id: string,
    scope?: Prisma.ApplicationWhereInput,
  ) => Promise<RelationDto>;
  update: (
    previous: RelationEndpoints,
    data: RelationData,
    scope?: Prisma.ApplicationWhereInput,
  ) => Promise<RelationDto>;
  delete: (id: string, scope?: Prisma.ApplicationWhereInput) => Promise<void>;
  getRelationGraph: (
    applicationId: string,
    maxDepth: number,
    scope?: Prisma.ApplicationWhereInput,
  ) => Promise<RelationGraphDto>;
}
