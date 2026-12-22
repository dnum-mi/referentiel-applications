import { RelationType, type RelationDto } from "@/client/types.gen";
import type { RelationUpdate } from "@/models/relations";

export function buildRelationUpdate(
  relation: Pick<RelationDto, "id" | "applicationSourceId">,
  currentApplicationId: string,
  edited: {
    type: RelationType | "successor";
    mediationServiceId: string | null;
    counterpartId: string;
  },
): RelationUpdate {
  const fromSource = relation.applicationSourceId === currentApplicationId;
  const counterpartId = fromSource ? edited.counterpartId : relation.applicationSourceId;
  // Seul le remplacement propose les deux sens depuis la fiche courante.
  const incoming = edited.type === "successor" || (!fromSource && edited.type !== RelationType.IN_REPLACEMENT_OF);

  return {
    id: relation.id,
    type: edited.type === "successor" ? RelationType.IN_REPLACEMENT_OF : edited.type,
    mediationServiceId: edited.mediationServiceId,
    applicationSourceId: incoming ? counterpartId : currentApplicationId,
    applicationTargetId: incoming ? currentApplicationId : counterpartId,
  };
}
