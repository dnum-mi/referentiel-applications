import type { RelationDto } from "./application/dto/relation-application.dto";

export function relationAddMetadata(
  {
    sourceApplication,
    targetApplication,
  }: Pick<RelationDto, "sourceApplication" | "targetApplication">,
  createdById: string,
) {
  return [
    {
      applicationId: sourceApplication.id,
      title: `de la relation avec ${targetApplication.label}`,
    },
    {
      applicationId: targetApplication.id,
      title: `de la relation avec ${sourceApplication.label}`,
    },
  ].map((entry) => ({ ...entry, createdById, type: "add" as const }));
}
