import type { RolePermissionsDto } from "@/client/types.gen";

export const allFalsePermissions: RolePermissionsDto = {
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
};
