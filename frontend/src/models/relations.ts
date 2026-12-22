import type { DeclareSuccessorDto, RelationApplicationDto, RelationDto, UpdateRelationDto } from "@/client";

export type RelationCreate = RelationApplicationDto | DeclareSuccessorDto;
export type RelationUpdate = UpdateRelationDto & Pick<RelationDto, "id" | "applicationSourceId">;
export type RelationDelete = Pick<RelationDto, "id" | "applicationSourceId" | "applicationTargetId">;

export class RelationReadError extends Error {}
