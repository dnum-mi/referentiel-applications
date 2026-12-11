import type { APP_PERMISSIONS } from "src/common/utils/types";

export const defaultEditablePermissions = {
  AppRead: false,
  AppWrite: false,
  ActorRead: false,
  ActorWrite: false,
  ComplianceRead: false,
  ComplianceWrite: false,
  HostingRead: false,
  HostingWrite: false,
  MetadataRead: false,
  DataRead: false,
  DataWrite: false,
  TechnologyRead: false,
  TechnologyWrite: false,
  RelationRead: false,
  RelationWrite: false,
  LinkRead: false,
  LinkWrite: false,
  ReportRead: false,
  ReportPost: false,
  ReportManage: false,
} as const;

export const initialRolePermissions = {
  ...defaultEditablePermissions,
  AppWritePriority: false,
} as const satisfies Record<APP_PERMISSIONS, false>;
