import { assertApplicationInScope } from "../utils/application-scope";
import { Injectable } from "@nestjs/common";
import { Permission, UserType } from "@prisma/client";
import { PrismaService } from "src/prisma/prisma.service";
import { Requestor } from "src/user/entities/user.entity";
import { APP_PERMISSIONS, AppPermissionsValues } from "../utils/types";
import {
  READ_APP_PERMISSIONS,
  roleToAppPermissions,
} from "src/permissions/role-to-permissions";
import { actorTypePermissions } from "../utils/actor-type-permissions";
import { QueryBuilderGroupActor } from "./prisma-query-builder.service";
import { organizationWithinScope } from "src/common/utils/organization-scope.utils";
import { emailEquals } from "src/common/utils/email.utils";
import { IMPERSONATION_AUTH } from "src/permissions/impersonation-auth";
import {
  DELEGATED_AUTH,
  globalPermissions,
} from "src/permissions/delegated-auth";

/** Permissions applicatives conservées par une session rétrogradée (#1985) : lectures seules. */
const STEP_DOWN_APP_PERMISSIONS: ReadonlySet<string> = READ_APP_PERMISSIONS;

const actorPermissionsInclude = {
  appPermissions: true,
  roleType: { select: { permissions: true } },
} as const;

@Injectable()
export class CheckPermissions {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queryBuilderGroupActor: QueryBuilderGroupActor,
  ) {}

  assertApplicationInScope(
    user: Requestor,
    applicationId: string,
  ): Promise<void> {
    return assertApplicationInScope(this.prisma, user, applicationId);
  }

  /**
   * Vrai si l'utilisateur détient au moins une des permissions demandées. Sans `applicationId`,
   * seules les permissions globales comptent. Fonction pure : `user` n'est jamais modifié (B22).
   */
  async can(
    permissions: Permission[],
    user: Requestor,
    applicationId?: string,
  ): Promise<boolean> {
    if (!permissions?.length) return true;
    const userPermissions = await this.effectivePermissions(
      user,
      applicationId,
    );
    return permissions.some((permission) => userPermissions.has(permission));
  }

  /**
   * Permissions globales (rôle + additionnelles), plus les permissions applicatives sur
   * `applicationId` s'il est fourni. Permet plusieurs contrôles sans résoudre la couche 3
   * à chaque fois.
   */
  async effectivePermissions(
    user: Requestor,
    applicationId?: string,
  ): Promise<Set<Permission>> {
    const appPermissions = applicationId
      ? await this.resolveAppPermissions(applicationId, user)
      : [];
    return new Set<Permission>([
      ...user.permissions,
      ...user.additionalPermissions,
      ...appPermissions,
    ]);
  }

  /**
   * Permissions applicatives (couche 3) de l'utilisateur sur une application : types d'acteur
   * par e-mail et par groupe (ou type par défaut), plus la projection du rôle si l'application
   * relève de son périmètre. Point d'entrée unique pour la garde ET pour `my-perms` (#2510).
   */
  async resolveAppPermissions(
    applicationId: string,
    user: Requestor,
  ): Promise<APP_PERMISSIONS[]> {
    const impersonation = user[IMPERSONATION_AUTH];
    if (impersonation) {
      const [adminPermissions, targetPermissions] = await Promise.all([
        this.effectivePermissions(impersonation.admin, applicationId),
        this.effectivePermissions(impersonation.target, applicationId),
      ]);
      return AppPermissionsValues.filter(
        (permission) =>
          adminPermissions.has(permission) && targetPermissions.has(permission),
      );
    }
    if (user.type === UserType.bot) {
      // Le rôle et le périmètre du token plafonnent aussi un traitement machine.
      // Un acteur attribué au bot ne doit pas relever le plafond du token.
      return this.getUserRolePermissions(applicationId, user);
    }
    const delegated = user[DELEGATED_AUTH];
    if (delegated) {
      const [humanAppPermissions, serviceRolePermissions] = await Promise.all([
        this.resolveAppPermissions(applicationId, delegated.human),
        this.getUserRolePermissions(applicationId, delegated.service),
      ]);
      const humanPermissions = new Set([
        ...globalPermissions(delegated.human),
        ...humanAppPermissions,
      ]);
      const servicePermissions = new Set([
        ...globalPermissions(delegated.service),
        ...serviceRolePermissions,
      ]);
      // Le rôle du service est un plafond : ses acteurs éventuels ou le type
      // d'acteur par défaut ne doivent pas transformer un jeton READER en écrivain.
      return AppPermissionsValues.filter(
        (permission) =>
          humanPermissions.has(permission) &&
          servicePermissions.has(permission),
      );
    }
    const [actorPermissions, userRolePermissions] = await Promise.all([
      this.getUserAppPermissions(applicationId, user),
      this.getUserRolePermissions(applicationId, user),
    ]);
    const permissions = [
      ...new Set([...actorPermissions, ...userRolePermissions]),
    ];
    // #1985 : la couche 3 ne dépend ni du rôle ni du périmètre (acteur par e-mail ou par
    // groupe, type par défaut) : elle survit à la réécriture du principal. Sous session
    // faible, un « utilisateur standard » ne conserve que les LECTURES sur ses applications —
    // sans ce point de coupe unique, le mot de passe seul d'un acteur suffirait à écrire sur
    // ses fiches et à s'ajouter comme acteur. AppRead / ReportRead / ReportPost, absents de
    // READ_APP_PERMISSIONS, restent couverts par le socle global du rôle VISITOR.
    return user.authLevel?.downgraded
      ? permissions.filter((permission) =>
          STEP_DOWN_APP_PERMISSIONS.has(permission),
        )
      : permissions;
  }

  private async getUserAppPermissions(applicationId: string, user: Requestor) {
    const userOrganization: string | null = user.organization?.path ?? null;

    const [emailActors, groupActors] = await Promise.all([
      this.prisma.actor.findMany({
        // #2501 : rapprochement insensible à la casse (acteur saisi à la main vs e-mail SSO).
        where: {
          applicationId,
          email: emailEquals(user.email),
          isGroup: false,
        },
        include: { actorType: { include: actorPermissionsInclude } },
        distinct: ["actorTypeId"],
      }),
      userOrganization === null
        ? Promise.resolve([])
        : this.prisma.$queryRaw<{ actorTypeId: string | null }[]>(
            this.queryBuilderGroupActor.buildByApplication(applicationId, user),
          ),
    ]);

    const groupActorTypeIds = groupActors.flatMap(({ actorTypeId }) =>
      actorTypeId === null ? [] : [actorTypeId],
    );
    const groupActorTypes =
      groupActorTypeIds.length > 0
        ? await this.prisma.actorType.findMany({
            where: { id: { in: groupActorTypeIds } },
            include: actorPermissionsInclude,
          })
        : [];

    // Aucun Actor ne correspond (ni par email, ni par groupe/organisation) : l'utilisateur
    // hérite des droits du type d'acteur système par défaut (isDefault), pilotés comme tout
    // autre type via la matrice AppPermissions éditable.
    if (emailActors.length === 0 && groupActors.length === 0) {
      return this.getDefaultActorTypePermissions();
    }

    // Un acteur historique sans type reste un acteur, mais n'accorde aucun droit de matrice.
    return [
      ...emailActors.flatMap((actor) => actorTypePermissions(actor.actorType)),
      ...groupActorTypes.flatMap(actorTypePermissions),
    ];
  }

  private async getDefaultActorTypePermissions(): Promise<APP_PERMISSIONS[]> {
    return actorTypePermissions(
      await this.prisma.actorType.findFirst({
        where: { isDefault: true },
        include: actorPermissionsInclude,
      }),
    );
  }

  private async getUserRolePermissions(
    applicationId: string,
    user: Requestor,
  ): Promise<APP_PERMISSIONS[]> {
    // If user has no scope, it has all app permissions related to its role, otherwise we check if there is an actor with the same scope as the user, if there is, it has all app permissions related to its role, if not, it has no permission
    const scopedPermissions: string | undefined = user?.scopeOrganization?.path;
    if (!scopedPermissions) return roleToAppPermissions(user.role);
    const actorsFromScope = await this.prisma.actor.findMany({
      where: {
        applicationId,
        organization: organizationWithinScope(scopedPermissions),
      },
      distinct: ["actorTypeId"],
    });

    if (actorsFromScope.length > 0) {
      return roleToAppPermissions(user.role);
    }

    const hasMatchingBusinessDivision = await this.hasBusinessDivisionScope(
      applicationId,
      scopedPermissions,
    );

    if (hasMatchingBusinessDivision) {
      return roleToAppPermissions(user.role);
    }

    return [];
  }

  /** Projection du rôle du compte, réutilisée pour expliquer une décision sans la recalculer ailleurs. */
  public projectedRolePermissions(
    applicationId: string,
    user: Requestor,
  ): Promise<APP_PERMISSIONS[]> {
    return this.getUserRolePermissions(applicationId, user);
  }

  private async hasBusinessDivisionScope(
    applicationId: string,
    scopedPermissions: string,
  ): Promise<boolean> {
    const businessDivision = await this.prisma.businessDivision.findFirst({
      where: {
        applications: {
          some: { id: applicationId },
        },
        organizations: {
          some: organizationWithinScope(scopedPermissions),
        },
      },
      include: {
        organizations: true,
      },
    });

    return !!businessDivision;
  }
}
