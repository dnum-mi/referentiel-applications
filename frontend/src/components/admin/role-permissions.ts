export const legacyRoleCode = /^LEGACY_[0-9a-f]{32}$/i;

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
