import type { Prisma } from "@prisma/client";

// La médiation est elle-même une fiche application. Un lien n'est visible
// que si toutes les fiches qu'il révèle appartiennent au périmètre.
export function relationScopeWhere(
  scope?: Prisma.ApplicationWhereInput,
): Prisma.RelationWhereInput {
  if (!scope) return {};
  return {
    sourceApplication: scope,
    targetApplication: scope,
    AND: { OR: [{ mediationServiceId: null }, { mediationService: scope }] },
  };
}
