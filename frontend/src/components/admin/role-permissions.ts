type RoleIdentity = { code: string; label: string };
const legacyRoleCode = /^LEGACY_[0-9a-f]{32}$/i;
const labelKey = (label: string) => label.trim().normalize().toLocaleLowerCase("fr");

// Les rôles migrés ont un code technique unique, mais leur libellé peut être partagé.
export function duplicateRoleLabels(roles: RoleIdentity[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { label } of roles) {
    const key = labelKey(label);
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return duplicates;
}

export function visibleRoleCode(role: RoleIdentity, duplicates: ReadonlySet<string>) {
  return legacyRoleCode.test(role.code) && !duplicates.has(labelKey(role.label)) ? null : role.code;
}

export function roleLabel(role: RoleIdentity | string, duplicates: ReadonlySet<string>) {
  // L’aperçu de réaffectation fournit le libellé et le code déjà assemblés.
  if (typeof role === "string") {
    const label = role.replace(/ \(LEGACY_[0-9a-f]{32}\)$/i, "");
    return duplicates.has(labelKey(label)) ? role : label;
  }
  const code = visibleRoleCode(role, duplicates);
  return code ? `${role.label} (${code})` : role.label;
}

export const domains = {
  App: "Informations générales",
  Hosting: "Hébergements",
  Link: "Liens externes",
  Compliance: "Conformités",
  Actor: "Acteurs",
  Technology: "Technologies",
  Relation: "Relations applicatives",
  Data: "Données",
  Report: "Signalements",
  Metadata: "Modifications (historique)",
} as const;
export type Domain = keyof typeof domains;
export const domainKeys = Object.keys(domains) as Domain[];

export const reportLevels = [
  { value: "none", text: "Rien", rights: { ReportRead: false, ReportPost: false, ReportManage: false } },
  { value: "Read", text: "Lecture", rights: { ReportRead: true, ReportPost: false, ReportManage: false } },
  { value: "Post", text: "Publication", rights: { ReportRead: false, ReportPost: true, ReportManage: false } },
  { value: "ReadPost", text: "Lecture et publication", rights: { ReportRead: true, ReportPost: true, ReportManage: false } },
  { value: "Manage", text: "Gestion", rights: { ReportRead: true, ReportPost: true, ReportManage: true } },
];
