import type { AppPermissions, Prisma } from "@prisma/client";
import { Permission as PermissionsRecord } from "@prisma/client";
import { typeguardIncludes } from "src/utils/typeguard-includes";

export type GLOBAL_PERMISSIONS = "read" | "write" | "admin";
export type GLOBAL_PERMS_MAP = Record<GLOBAL_PERMISSIONS, boolean>;
export type APP_PERMISSIONS = Exclude<
  keyof typeof Prisma.AppPermissionsScalarFieldEnum,
  "actorTypeId"
>;
export type APP_PERMS_MAP = Set<APP_PERMISSIONS>;

// uniquement utile pour faire matcher le typage avec une vraie valeur pour les class nest
export const AppPermissionsRecord = {
  AppRead: null,
  ComplianceWrite: null,
  RelationRead: null,
  RelationWrite: null,
  ActorRead: null,
  ActorWrite: null,
  ComplianceRead: null,
  AppWrite: null,
  HostingRead: null,
  HostingWrite: null,
  LinkRead: null,
  LinkWrite: null,
  MetadataRead: null,
  DataRead: null,
  DataWrite: null,
  TechnologyRead: null,
  TechnologyWrite: null,
  ReportRead: null,
  ReportManage: null,
  ReportPost: null,
  AppWritePriority: null,
} as const satisfies Record<APP_PERMISSIONS, null>;

export const AppPermissionsValues = Object.keys(
  AppPermissionsRecord,
) as APP_PERMISSIONS[];

export const transformAppPermissionsObjectToArray = (
  appPermissions: Omit<AppPermissions, "actorTypeId">,
) => {
  return Object.keys(appPermissions).filter((value) => {
    // #3260 : les anciennes valeurs de matrice ne doivent plus accorder cette capacité.
    if (value === PermissionsRecord.AppWritePriority) return false;
    if (typeguardIncludes(value, Object.values(PermissionsRecord))) {
      return appPermissions[value];
    }
    return false;
  }) as APP_PERMISSIONS[];
};

export type MetadataConfig<T> = {
  userId: string;
  getColumn?: (entity: T) => string;
  entity: string;
  gender: string;
  fields?: Record<string, string>;
};
export type ServiceOptions<T, TDelegate> = {
  applicationId?: string;
  triggerQualityUpdate?: boolean;
  metadata?: MetadataConfig<T>;
  include?: Prisma.Args<TDelegate, "findUnique">["include"];
  existingEntity?: T; // Used to skip duplicate findOne call during update
};
