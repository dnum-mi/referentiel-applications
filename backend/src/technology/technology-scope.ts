import {
  INVALID_AUTH_SCOPE,
  TECHNOLOGY_ROLE_REQUIRED,
} from "src/common/http/error-responses";
import { ForbiddenException } from "@nestjs/common";
import { type Prisma, Roles } from "@prisma/client";
import { organizationApplicationsWhere } from "src/common/utils/application-scope";
import type { Requestor } from "src/user/entities/user.entity";

export function technologyScopeWhere(
  requestor: Requestor,
): Prisma.ApplicationWhereInput | undefined {
  if (
    requestor.role !== Roles.READER &&
    requestor.role !== Roles.CONTRIBUTOR &&
    requestor.role !== Roles.ADMIN
  ) {
    throw new ForbiddenException(TECHNOLOGY_ROLE_REQUIRED);
  }

  // AuthMiddleware fournit le principal effectif : en délégation, ce périmètre
  // est déjà l'intersection de ceux de l'utilisateur et du service.
  const scope = requestor.scopeOrganization?.path;
  if (requestor.scopeOrganizationId && !scope) {
    throw new ForbiddenException(INVALID_AUTH_SCOPE);
  }
  return scope ? organizationApplicationsWhere(scope) : undefined;
}
