import type { PermissionAuditDto } from "src/actorType/dto/app-perms-matrix-history.dto";
import type { RolePermissionsDto } from "./dto/role-type.dto";

// Préfixe utilisé pour retrouver, parmi les entrées Metadata (globales, sans applicationId),
// celles qui journalisent une modification de la matrice des droits.
export const MATRIX_HISTORY_DESCRIPTION_PREFIX =
  "Modification de la matrice des droits";

// Les anciens clients affichent la description de la matrice en HTML.
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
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

type Identity = { id: string; code: string | null; label: string };
type Value = string | boolean | null;

export function auditObject(
  { id, code, label }: Identity,
  changes: ReturnType<typeof change>[],
) {
  return { id, code, label, changes };
}

function change(field: string, label: string, before: Value, after: Value) {
  return { field, label, before, after };
}

export function permissionChanges(
  before: RolePermissionsDto,
  after: RolePermissionsDto,
) {
  return (Object.keys(PERM_FIELDS) as (keyof RolePermissionsDto)[])
    .filter((field) => before[field] !== after[field])
    .map((field) =>
      change(field, PERM_FIELDS[field], before[field], after[field]),
    );
}

export function permissionLine(c: ReturnType<typeof change>) {
  return `${c.label}: ${c.before ? "Oui" : "Non"} → ${c.after ? "Oui" : "Non"}`;
}

export function assignmentAudit(
  type: Identity,
  before: Identity | null,
  after: Identity | null,
) {
  return {
    operation: after ? "roleAssigned" : "roleUnassigned",
    objects: [
      auditObject(type, [
        change(
          "roleId",
          "Identifiant du rôle",
          before?.id ?? null,
          after?.id ?? null,
        ),
        change(
          "roleCode",
          "Code du rôle",
          before?.code ?? null,
          after?.code ?? null,
        ),
        change(
          "roleLabel",
          "Libellé du rôle",
          before?.label ?? null,
          after?.label ?? null,
        ),
      ]),
    ],
  } satisfies PermissionAuditDto;
}

type RoleFields = { label: string; description: string | null };
export function roleChanges(before: RoleFields, after: RoleFields) {
  return [
    change("label", "Libellé", before.label, after.label),
    change("description", "Description", before.description, after.description),
  ].filter((c) => c.before !== c.after);
}

export function roleSnapshot(
  role: Identity & RoleFields & { isSystem: boolean },
  permissions: RolePermissionsDto & { AppWritePriority: boolean },
  operation: "roleCreated" | "roleDeleted",
) {
  const values = {
    label: role.label,
    description: role.description,
    isSystem: role.isSystem,
    ...permissions,
  };
  const labels = {
    label: "Libellé",
    description: "Description",
    isSystem: "Rôle système",
    ...PERM_FIELDS,
    AppWritePriority: "Priorité - Écriture",
  };
  const changes = (Object.keys(labels) as (keyof typeof labels)[]).map(
    (field) =>
      operation === "roleCreated"
        ? change(field, labels[field], null, values[field])
        : change(field, labels[field], values[field], null),
  );
  return { operation, objects: [auditObject(role, changes)] };
}

export const LEGACY_ROLE_PREFIX = '{"entity":"RoleType",';

export function legacyRoleAudit(description: string) {
  if (!description.startsWith(LEGACY_ROLE_PREFIX)) return;
  try {
    const { id, code, before, after } = JSON.parse(
      description
        .replaceAll("&gt;", ">")
        .replaceAll("&lt;", "<")
        .replaceAll("&amp;", "&"),
    );
    if (
      typeof id === "string" &&
      typeof code === "string" &&
      [before, after].every(
        (v) =>
          typeof v?.label === "string" &&
          (v.description === null || typeof v.description === "string"),
      )
    ) {
      return {
        operation: "roleUpdated",
        objects: [
          auditObject(
            { id, code, label: after.label },
            roleChanges(before, after),
          ),
        ],
      } satisfies PermissionAuditDto;
    }
  } catch {
    // Une ancienne description tronquée reste consultable comme texte.
  }
}
