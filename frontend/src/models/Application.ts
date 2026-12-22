import type {
  ActorDto,
  ApplicationDto,
  ApplicationPriorityRestart,
  ApplicationStatus,
  ApplicationStatusDto,
  ApplicationType,
  ApplicationControllerGetMyPermsResponse,
  BusinessDivisionDto,
  ComplianceDto,
  ContactAdminDto,
  CreateApplicationDto,
  CreateApplicationStatusDto,
  LabelDto,
  LinkDto,
  MetadataDto,
  RelationDto,
  RelationType,
} from "@/client/types.gen";

export class ApplicationAccessDeniedError extends Error {
  constructor() {
    super("Vous n’avez pas accès à cette application.");
  }
}

export type Application = ApplicationDto & {
  labels?: LabelDto[];
  organisationCode?: string;
  tags?: string[];
  type?: ApplicationType;
  views?: number;
  actors?: ActorDto[];
  compliances?: ComplianceDto[];
  externalRessource?: LinkDto[];
  relationsAsSource?: Relation[];
  relationsAsTarget?: Relation[];
  metadatas?: MetadataDto[];
};

export type CreateApplicationWithPerms = CreateApplicationDto & { myPerms: Set<APP_PERMISSIONS> };
// Application complète (DTO + relations chargées par l'API) avec les permissions de l'utilisateur.
// `contactAdmin` n'est renseigné que si l'utilisateur n'a pas la lecture complète de la fiche
// (cf. ApplicationPage.vue) : l'administrateur à contacter pour obtenir plus de droits (#2593).
export type ApplicationWithPerms = Application & { myPerms: Set<APP_PERMISSIONS>; contactAdmin?: ContactAdminDto };

// Données de préremplissage du formulaire d'application, communes aux modes
// création (CreateApplicationDto, statut objet) et édition (ApplicationDto, statut chaîne).
export type ApplicationFormInitialData = {
  id?: string;
  label?: string;
  shortName?: string | null;
  description?: string;
  logo?: string | null;
  status?: CreateApplicationStatusDto | ApplicationStatus;
  purposes?: string[];
  targetPopulations?: string[];
  priorityRestart?: ApplicationPriorityRestart | null;
  type?: ApplicationType;
  tags?: string[];
  businessDivisions?: BusinessDivisionDto[];
  currentStatus?: ApplicationStatusDto | null;
  quality?: number | null;
  myPerms?: Set<APP_PERMISSIONS>;
};

export type Relation = RelationDto & {
  type: RelationType;
  sourceApplication?: Application;
  targetApplication?: Application;
};

// refer directly to columns in database
export type APP_PERMISSIONS = ApplicationControllerGetMyPermsResponse[number];

// Permissions de lecture composant la "lecture totale" d'une application, en miroir de
// READ_APP_PERMISSIONS (backend/src/permissions/role-to-permissions.ts) : un utilisateur qui ne
// les détient pas toutes n'a qu'un accès partiel (ou nul) à la fiche.
export const FULL_READ_APP_PERMISSIONS: APP_PERMISSIONS[] = [
  "ActorRead",
  "ComplianceRead",
  "HostingRead",
  "RelationRead",
  "LinkRead",
  "MetadataRead",
  "DataRead",
  "TechnologyRead",
];

export function hasFullReadAppPermissions(myPerms: Set<APP_PERMISSIONS> | undefined): boolean {
  if (!myPerms) return false;
  return FULL_READ_APP_PERMISSIONS.every((permission) => myPerms.has(permission));
}
