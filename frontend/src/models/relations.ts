import type { DeclareSuccessorDto, RelationApplicationDto, RelationDto } from "@/client";

export type RelationCreate = RelationApplicationDto | DeclareSuccessorDto;
export type RelationUpdate = RelationApplicationDto & Pick<RelationDto, "id" | "applicationSourceId">;
export type RelationDelete = Pick<RelationDto, "id" | "applicationSourceId" | "applicationTargetId">;

export class RelationReadError extends Error {}
