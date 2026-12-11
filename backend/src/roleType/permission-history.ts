import type { RolePermissionsDto } from "./dto/role-type.dto";

// Préfixe utilisé pour retrouver, parmi les entrées Metadata (globales, sans applicationId),
// celles qui journalisent une modification de la matrice des droits.
export const MATRIX_HISTORY_DESCRIPTION_PREFIX =
  "Modification de la matrice des droits";

// Le libellé du type d'acteur est une donnée admin (éditable librement) : on l'échappe avant de
// l'insérer dans une description affichée en `<b>` (rendue en v-html côté front) pour éviter
// toute injection HTML depuis ce champ.
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Libellés des lignes d'historique, dans l'ordre d'affichage de la matrice (= ordre des
// onglets de la fiche, #2083).
export const PERM_FIELDS = {
  AppRead: "Informations - Lecture",
  AppWrite: "Informations - Écriture",
  HostingRead: "Hébergements - Lecture",
  HostingWrite: "Hébergements - Écriture",
  LinkRead: "Liens - Lecture",
  LinkWrite: "Liens - Écriture",
  ComplianceRead: "Conformités - Lecture",
  ComplianceWrite: "Conformités - Écriture",
  ActorRead: "Acteurs - Lecture",
  ActorWrite: "Acteurs - Écriture",
  TechnologyRead: "Technologie - Lecture",
  TechnologyWrite: "Technologie - Écriture",
  RelationRead: "Relations - Lecture",
  RelationWrite: "Relations - Écriture",
  DataRead: "Données - Lecture",
  DataWrite: "Données - Écriture",
  ReportRead: "Signalements - Lecture",
  ReportPost: "Signalements - Publication",
  ReportManage: "Signalements - Gestion",
  MetadataRead: "Historique - Lecture",
} satisfies Record<keyof RolePermissionsDto, string>;

export function permissionChanges(
  before: RolePermissionsDto,
  after: RolePermissionsDto,
) {
  const changes: string[] = [];
  for (const field of Object.keys(
    PERM_FIELDS,
  ) as (keyof RolePermissionsDto)[]) {
    if (before[field] !== after[field]) {
      changes.push(
        `${PERM_FIELDS[field]}: ${before[field] ? "Oui" : "Non"} → ${after[field] ? "Oui" : "Non"}`,
      );
    }
  }
  return changes;
}
