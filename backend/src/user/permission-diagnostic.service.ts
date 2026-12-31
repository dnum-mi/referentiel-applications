import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Actor, Permission, Prisma, UserType } from "@prisma/client";
import { CheckPermissions } from "src/common/service/check-permissions.service";
import { QueryBuilderGroupActor } from "src/common/service/prisma-query-builder.service";
import { isApplicationInScope } from "src/common/utils/application-scope";
import { actorTypePermissions } from "src/common/utils/actor-type-permissions";
import { emailEquals } from "src/common/utils/email.utils";
import { AppPermissionsValues } from "src/common/utils/types";
import {
  PERMISSIONS_LABELS,
  RolesWording,
} from "src/permissions/permission-labels";
import { principalToPermissions } from "src/permissions/role-to-permissions";
import { PrismaService } from "src/prisma/prisma.service";
import { Requestor } from "./entities/user.entity";
import {
  DiagnosticActorTypeDto,
  PermissionDiagnosticDto,
  PermissionSourceDto,
} from "./dto/permission-diagnostic.dto";

const typeInclude = {
  appPermissions: true,
  roleType: { include: { permissions: true } },
} satisfies Prisma.ActorTypeInclude;
type ActorType = Prisma.ActorTypeGetPayload<{ include: typeof typeInclude }>;

function identity(type: ActorType): DiagnosticActorTypeDto {
  return {
    id: type.id,
    code: type.code,
    label: type.label,
    role: type.roleType && {
      id: type.roleType.id,
      code: type.roleType.code,
      label: type.roleType.label,
    },
  };
}

function actorPermissionSource(
  type: ActorType,
  actor?: Pick<Actor, "id" | "isGroup">,
): PermissionSourceDto {
  const role = type.roleType;
  let kind: PermissionSourceDto["kind"];
  let assignment: string;
  if (actor) {
    kind = role ? "actor-role" : "legacy-actor-type";
    assignment = actor.isGroup
      ? "Affectation de groupe"
      : "Affectation individuelle";
  } else {
    kind = role ? "default-role" : "default-actor-type";
    assignment = "Type par défaut";
  }
  const origin = role
    ? `rôle ${role.label} (${role.code})`
    : "matrice historique";
  return {
    kind,
    label: `${assignment} : ${type.label} — ${origin}`,
    actorId: actor?.id,
    actorTypeId: type.id,
    roleTypeId: role?.id,
  };
}

@Injectable()
export class PermissionDiagnosticService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checker: CheckPermissions,
    private readonly groups: QueryBuilderGroupActor,
  ) {}

  async inspect(
    userId: string,
    applicationId: string,
  ): Promise<PermissionDiagnosticDto> {
    const [target, application] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        include: { organization: true, scopeOrganization: true },
      }),
      this.prisma.application.findUnique({
        where: { id: applicationId },
        select: { id: true, label: true },
      }),
    ]);
    if (!target || !application)
      throw new NotFoundException({
        code: "RESOURCE_NOT_FOUND",
        message: "The requested resource was not found.",
      });
    const principal: Requestor = {
      ...target,
      permissions: principalToPermissions(target),
    };
    const sources = new Map<Permission, PermissionSourceDto[]>();
    const add = (permissions: Permission[], source: PermissionSourceDto) => {
      for (const permission of permissions)
        sources.set(permission, [...(sources.get(permission) ?? []), source]);
    };
    add(principal.permissions, {
      kind: "global-role",
      label: `Rôle global : ${RolesWording[target.role]}`,
    });
    add(target.additionalPermissions, {
      kind: "individual-permission",
      label: "Permission individuelle",
    });
    const scope = target.scopeOrganization
      ? ` — ${target.scopeOrganization.path}`
      : "";
    add(await this.checker.projectedRolePermissions(applicationId, principal), {
      kind: "role-projection",
      label: `Projection du rôle ${RolesWording[target.role]} sur l’application${scope}`,
    });

    let defaultType: ActorType | null = null;
    // Un compte machine est plafonné par son rôle : ses acteurs ne sont pas une source.
    const groupIds =
      target.type !== UserType.bot && target.organization
        ? await this.prisma.$queryRaw<{ id: string }[]>(
            this.groups.buildActorIdsByApplication(applicationId, principal),
          )
        : [];
    const assignments =
      target.type === UserType.bot
        ? []
        : await this.prisma.actor.findMany({
            where: {
              applicationId,
              OR: [
                { email: emailEquals(target.email), isGroup: false },
                {
                  id: { in: groupIds.map((actor) => actor.id) },
                  isGroup: true,
                },
              ],
            },
            include: {
              organization: { select: { path: true } },
              actorType: { include: typeInclude },
            },
            orderBy: { id: "asc" },
          });
    for (const actor of assignments) {
      if (actor.actorType)
        add(
          actorTypePermissions(actor.actorType),
          actorPermissionSource(actor.actorType, actor),
        );
    }
    if (target.type !== UserType.bot && assignments.length === 0) {
      defaultType = await this.prisma.actorType.findFirst({
        where: { isDefault: true },
        include: typeInclude,
      });
      if (defaultType)
        add(
          actorTypePermissions(defaultType),
          actorPermissionSource(defaultType),
        );
    }

    // Le moteur reste l’autorité. Si les données ont changé entre les lectures,
    // refuser l’instantané au lieu d’afficher un droit sans source cohérente.
    const [effective, applicationInScope] = await Promise.all([
      this.checker.effectivePermissions(principal, applicationId),
      isApplicationInScope(this.prisma, principal, applicationId),
    ]);
    if (
      effective.size !== sources.size ||
      [...effective].some((permission) => !sources.has(permission))
    ) {
      throw new ConflictException({
        code: "PERMISSIONS_CHANGED",
        message: "Permissions changed during diagnostic. Please retry.",
      });
    }
    const appPermissions: ReadonlySet<Permission> = new Set(
      AppPermissionsValues,
    );
    return {
      context: "account",
      generatedAt: new Date().toISOString(),
      user: {
        id: target.id,
        email: target.email,
        role: target.role,
        type: target.type,
        isBlocked: target.isBlocked,
        scopeOrganizationPath: target.scopeOrganization?.path ?? null,
      },
      application,
      applicationInScope,
      assignments: assignments.map((actor) => ({
        id: actor.id,
        kind: actor.isGroup ? "group" : "individual",
        organizationPath: actor.organization?.path ?? null,
        actorType: actor.actorType ? identity(actor.actorType) : null,
      })),
      defaultActorType: defaultType ? identity(defaultType) : null,
      permissions: Object.values(Permission)
        // Les codes techniques suivent l’ordre des chaînes, indépendamment de la langue du serveur.
        .sort((left, right) => Number(left > right) - Number(left < right))
        .map((permission) => ({
          permission,
          label: PERMISSIONS_LABELS[permission],
          scope: appPermissions.has(permission) ? "application" : "global",
          granted:
            !target.isBlocked &&
            effective.has(permission) &&
            (applicationInScope || !appPermissions.has(permission)),
          sources: sources.get(permission) ?? [],
        })),
    };
  }
}
