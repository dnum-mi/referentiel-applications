import type { AppPermissions, RolePermissions } from "@prisma/client";
import { transformAppPermissionsObjectToArray } from "./types";

/** A linked role is authoritative, even when its matrix is absent (deny all).
 * Legacy matrices remain readable until the iso-permission migration runs.
 */
export function actorTypePermissions(
  type: {
    roleTypeId?: string | null;
    roleType?: { permissions: RolePermissions | null } | null;
    appPermissions: AppPermissions[];
  } | null,
) {
  if (!type) return [];
  if (type.roleTypeId || type.roleType) {
    return type.roleType?.permissions
      ? transformAppPermissionsObjectToArray(type.roleType.permissions)
      : [];
  }
  return type.appPermissions.flatMap(transformAppPermissionsObjectToArray);
}
