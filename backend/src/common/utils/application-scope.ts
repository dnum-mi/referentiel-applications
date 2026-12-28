import { ForbiddenException } from "@nestjs/common";
import { type Prisma, Roles } from "@prisma/client";
import { INVALID_AUTH_SCOPE } from "src/common/http/error-responses";
import { DELEGATED_AUTH } from "src/permissions/delegated-auth";
import { IMPERSONATION_AUTH } from "src/permissions/impersonation-auth";
import type { PrismaService } from "src/prisma/prisma.service";
import { TOKEN_ACCOUNT_ROLE } from "src/token/domain/token.entity";
import type { Requestor } from "src/user/entities/user.entity";
import { organizationWithinScope } from "./organization-scope.utils";

export function organizationApplicationsWhere(
  scope: string,
): Prisma.ApplicationWhereInput {
  const organization = organizationWithinScope(scope);
  return {
    OR: [
      { actors: { some: { organization } } },
      {
        businessDivisions: { some: { organizations: { some: organization } } },
      },
    ],
  };
}

// Une délégation ou une impersonation peut réduire le rôle effectif. Elle
// conserve la limite administrative, avec le périmètre intersecté par l'auth.
function hasAdministrativeScope(user: Requestor): boolean {
  const delegated = user[DELEGATED_AUTH];
  return (
    user.role === Roles.ADMIN ||
    user[TOKEN_ACCOUNT_ROLE] === Roles.ADMIN ||
    !!user[IMPERSONATION_AUTH] ||
    delegated?.human.role === Roles.ADMIN ||
    delegated?.service.role === Roles.ADMIN ||
    delegated?.service[TOKEN_ACCOUNT_ROLE] === Roles.ADMIN
  );
}

export function applicationScopeWhere(
  requestor?: Requestor,
): Prisma.ApplicationWhereInput | undefined {
  if (!requestor || !hasAdministrativeScope(requestor)) return undefined;
  const path = requestor.scopeOrganization?.path;
  if (requestor.scopeOrganizationId && !path) {
    throw new ForbiddenException(INVALID_AUTH_SCOPE);
  }
  return path ? organizationApplicationsWhere(path) : undefined;
}

export const APPLICATION_OUT_OF_SCOPE = {
  code: "APPLICATION_OUT_OF_SCOPE",
  message: "Application outside your administrative scope.",
};

export async function isApplicationInScope(
  prisma: PrismaService,
  requestor: Requestor | undefined,
  applicationId: string,
): Promise<boolean> {
  const scope = applicationScopeWhere(requestor);
  if (!scope) return true;
  const application = await prisma.application.findUnique({
    where: { ...scope, id: applicationId },
    select: { id: true },
  });
  return application !== null;
}

export async function assertApplicationInScope(
  prisma: PrismaService,
  requestor: Requestor | undefined,
  applicationId: string,
): Promise<void> {
  if (!(await isApplicationInScope(prisma, requestor, applicationId))) {
    throw new ForbiddenException(APPLICATION_OUT_OF_SCOPE);
  }
}
