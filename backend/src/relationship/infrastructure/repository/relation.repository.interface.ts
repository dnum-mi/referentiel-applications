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
  create: (data: RelationData) => Promise<RelationDto>;
  findAllForApplicationSource: (
    applicationSourceId: string,
  ) => Promise<RelationDto[]>;
  findOne: (id: string) => Promise<RelationDto>;
  update: (
    previous: RelationEndpoints,
    data: RelationData,
  ) => Promise<RelationDto>;
  delete: (id: string) => Promise<void>;
  getRelationGraph: (
    applicationId: string,
    maxDepth: number,
  ) => Promise<RelationGraphDto>;
}
