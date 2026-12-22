import { type Prisma, Roles, type User } from "@prisma/client";
import { isPathWithinScope } from "./organization-scope.utils";

export const applicationOrganizations = {
  actors: { select: { organization: { select: { path: true } } } },
  businessDivisions: {
    select: { organizations: { select: { path: true } } },
  },
} as const;

export const subscriberSelect = {
  id: true,
  role: true,
  scopeOrganizationId: true,
  scopeOrganization: { select: { path: true } },
} as const;

type Organizations = Prisma.ApplicationGetPayload<{
  select: typeof applicationOrganizations;
}>;
type Subscriber = Prisma.UserGetPayload<{ select: typeof subscriberSelect }>;

export function isScopedAdmin(
  user: Pick<User, "role" | "scopeOrganizationId">,
) {
  return user.role === Roles.ADMIN && user.scopeOrganizationId != null;
}

export function matchesApplicationScope(
  application: Organizations,
  path: string,
) {
  return (
    application.actors.some(({ organization }) =>
      isPathWithinScope(organization?.path, path),
    ) ||
    application.businessDivisions.some(({ organizations }) =>
      organizations.some((org) => isPathWithinScope(org.path, path)),
    )
  );
}

// Un abonnement peut être antérieur au changement de périmètre de l'abonné
// ou au déplacement de la fiche. Réévaluer les deux à chaque diffusion.
export function visibleSubscribers<T extends Subscriber>(
  application: Organizations & { subscribers: T[] },
): T[] {
  return application.subscribers.filter((subscriber) => {
    if (!isScopedAdmin(subscriber)) return true;
    const path = subscriber.scopeOrganization?.path;
    return path && matchesApplicationScope(application, path);
  });
}
