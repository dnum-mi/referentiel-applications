import { applicationScopeWhere } from "src/common/utils/application-scope";
import { errorKind } from "../common/utils/error-kind";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { NotificationType, Prisma } from "@prisma/client";

type ActorWithRelations = Prisma.ActorGetPayload<{
  include: { actorType: true; organization: true; application: true };
}>;
import { BaseService } from "src/common/base.service";
import { emailEquals, normalizeEmail } from "src/common/utils/email.utils";
import { EmailService } from "src/email/email.service";
import { NotificationService } from "src/notification/notification.service";
import { PrismaService } from "src/prisma/prisma.service";
import { ApplicationService } from "src/applications/application.service";
import {
  ActorFiltersDto,
  AdminActorFiltersDto,
  CreateActorDto,
  UpdateActorDto,
} from "./dto/actor.dto";
import { MetadatasService } from "src/metadatas/metadatas.service";
import { PaginatedResponseDto } from "src/common/dto";
import { OrganizationMaiaReferencesService } from "src/organization-maia-references/organization-maia-references.service";
import {
  getFullNameFromMaia,
  getOrganizationPathFromMaia,
} from "src/user/utils/maia.tools";
import {
  isPathWithinScope,
  organizationWithinScope,
} from "src/common/utils/organization-scope.utils";
import { Requestor } from "src/user/entities/user.entity";
const ACTOR_NOT_FOUND = {
  code: "ACTOR_NOT_FOUND",
  message: "Actor not found.",
};

@Injectable()
export class ActorService {
  private readonly baseService: BaseService<
    ActorWithRelations,
    PrismaService["actor"]
  >;
  private readonly actorInclude = {
    actorType: true,
    organization: true,
    application: true,
  };

  constructor(
    private readonly applicationService: ApplicationService,
    metadataService: MetadatasService,
    private readonly emailService: EmailService,
    private readonly notificationService: NotificationService,
    private readonly prisma: PrismaService,
    private readonly organizationMaiaReferencesService: OrganizationMaiaReferencesService,
  ) {
    this.baseService = new BaseService<
      ActorWithRelations,
      PrismaService["actor"]
    >(prisma.actor, prisma, metadataService, applicationService);
  }

  public async create(
    createActor: CreateActorDto,
    applicationId: string,
    requestorId: string,
  ) {
    const { organizationId, actorTypeId, ...rest } = createActor;

    const createdActor = await this.baseService.create(
      {
        ...rest,
        // #2501 : e-mail stocké en minuscules, pour que le rapprochement avec le compte SSO
        // ne dépende pas de la graphie saisie.
        email: normalizeEmail(rest.email),
        organizationId: organizationId ?? null,
        applicationId,
        actorTypeId,
      },
      {
        applicationId,
        include: this.actorInclude,
        metadata: {
          userId: requestorId,
          gender: "de l'acteur",
          getColumn: (entity) => {
            const actorInformation = entity.email || entity.organization?.path;
            return entity.isGroup
              ? ["groupe", entity.organization?.path].filter(Boolean).join(" ")
              : [entity.actorType?.label, actorInformation]
                  .filter(Boolean)
                  .join(" : ");
          },
          entity: "actorId",
        },
      },
    );

    await this.sendActorNotificationIfEnabled(createdActor, "created");

    return createdActor;
  }

  count(requestor: Requestor): Promise<number> {
    return this.prisma.actor.count({
      where: { application: applicationScopeWhere(requestor) },
    });
  }

  public async findOne(id: string, applicationId?: string) {
    const actor = await this.baseService.findOne(id, this.actorInclude);
    // Scoping (#2367) : sur une route `/applications/:applicationId/actors`, l'acteur doit
    // appartenir à cette application. Sinon un droit ActorRead sur A donnait accès à l'acteur
    // (email, nom) de n'importe quelle autre application par son id.
    if (applicationId && actor.applicationId !== applicationId) {
      throw new NotFoundException(ACTOR_NOT_FOUND);
    }
    return actor;
  }

  public async findAll(
    filters?: ActorFiltersDto,
  ): Promise<PaginatedResponseDto<ActorWithRelations>> {
    return this.baseService.findAll({
      where: filters?.applicationId
        ? { applicationId: filters.applicationId }
        : {},
      page: filters?.page,
      pageSize: filters?.pageSize,
    });
  }

  public async findAllGlobal(
    filters: AdminActorFiltersDto,
    requestor: Requestor,
  ): Promise<PaginatedResponseDto<ActorWithRelations>> {
    const where: Prisma.ActorWhereInput = this.scopeFilter(requestor);

    if (filters.search) {
      where.OR = [
        { email: { contains: filters.search, mode: "insensitive" } },
        { firstname: { contains: filters.search, mode: "insensitive" } },
        { lastname: { contains: filters.search, mode: "insensitive" } },
        {
          application: {
            label: { contains: filters.search, mode: "insensitive" },
          },
        },
      ];
    }

    const orderBy: Prisma.ActorOrderByWithRelationInput = {};
    if (filters.sortBy) {
      const order = filters.order ?? "asc";
      switch (filters.sortBy) {
        case "application":
          orderBy.application = { label: order };
          break;
        case "organization":
          orderBy.organization = { path: order };
          break;
        default:
          orderBy[filters.sortBy] = order;
      }
    }

    return this.prisma.actor.paginate({
      where,
      include: this.actorInclude,
      orderBy: filters.sortBy ? orderBy : undefined,
      page: filters.page,
      pageSize: filters.pageSize,
    });
  }

  public async updateGlobal(
    id: string,
    data: UpdateActorDto,
    requestor: Requestor,
  ): Promise<ActorWithRelations> {
    const actor = await this.baseService.findOne(id, this.actorInclude);
    this.assertWithinScope(actor, requestor);
    const applicationId = actor.applicationId;
    return this.update(id, data, applicationId, requestor.id);
  }

  public async deleteGlobal(id: string, requestor: Requestor) {
    const actor = await this.baseService.findOne(id, this.actorInclude);
    this.assertWithinScope(actor, requestor);
    const applicationId = actor.applicationId;
    return this.delete(id, applicationId, requestor.id);
  }

  public async findApplicationsByEmail(email: string, requestor: Requestor) {
    const actors = await this.prisma.actor.findMany({
      where: { ...this.scopeFilter(requestor), email: emailEquals(email) },
      include: { application: true },
      distinct: ["applicationId"],
    });

    return actors
      .filter((a) => a.application)
      .map((a) => ({
        id: a.application!.id,
        label: a.application!.label,
      }));
  }

  public async deleteAllByEmail(
    email: string,
    requestor: Requestor,
    applicationIds?: string[],
  ): Promise<{ count: number }> {
    const where: Prisma.ActorWhereInput = {
      ...this.scopeFilter(requestor),
      email: emailEquals(email),
    };
    if (applicationIds?.length) {
      where.applicationId = { in: applicationIds };
    }

    const actors = await this.prisma.actor.findMany({
      where,
      include: this.actorInclude,
    });

    for (const actor of actors) {
      await this.delete(actor.id, actor.applicationId, requestor.id);
    }

    return { count: actors.length };
  }

  public async updateAllByEmail(
    email: string,
    data: UpdateActorDto,
    requestor: Requestor,
    applicationIds?: string[],
  ): Promise<{ count: number }> {
    if (data.isGroup) {
      data.firstname = "";
      data.lastname = "";
    }

    const where: Prisma.ActorWhereInput = {
      ...this.scopeFilter(requestor),
      email: emailEquals(email),
    };
    if (applicationIds?.length) {
      where.applicationId = { in: applicationIds };
    }

    const actors = await this.prisma.actor.findMany({
      where,
      include: this.actorInclude,
    });

    for (const actor of actors) {
      await this.update(actor.id, data, actor.applicationId, requestor.id);
    }

    return { count: actors.length };
  }

  /**
   * #2446 — Un administrateur ayant un périmètre organisationnel n'administre que les acteurs
   * appartenant à ce périmètre. Sans périmètre (administrateur global), aucun filtre.
   */
  private scopeFilter(requestor: Requestor): Prisma.ActorWhereInput {
    const scopePath = requestor.scopeOrganization?.path;
    if (!scopePath) return {};
    return { organization: organizationWithinScope(scopePath) };
  }

  /**
   * #2446 — Contrôle unitaire du périmètre avant une écriture sur un acteur déjà chargé.
   * `NotFoundException` et non `Forbidden` : un acteur hors périmètre n'existe pas pour cet
   * administrateur, la réponse ne doit pas confirmer son existence.
   */
  private assertWithinScope(
    actor: ActorWithRelations,
    requestor: Requestor,
  ): void {
    const scopePath = requestor.scopeOrganization?.path;
    if (!scopePath) return;
    if (!isPathWithinScope(actor.organization?.path, scopePath)) {
      throw new NotFoundException(ACTOR_NOT_FOUND);
    }
  }

  public async update(
    id: string,
    data: UpdateActorDto,
    applicationId: string,
    requestorId: string,
  ): Promise<ActorWithRelations> {
    const oldActor = await this.baseService.findOne(id, this.actorInclude);
    // Scoping (#2367) : l'acteur doit appartenir à l'application de la route.
    if (oldActor.applicationId !== applicationId) {
      throw new NotFoundException(ACTOR_NOT_FOUND);
    }

    // `applicationId` est retiré du body (#2368) : le laisser dans `...rest` permettait de
    // reparenter son propre acteur vers une AUTRE application et d'y hériter des droits de son
    // type d'acteur (les AppPermissions sont liées globalement au type). Le rattachement ne se
    // change que par les routes d'administration dédiées.
    const {
      organizationId,
      actorTypeId,
      applicationId: _ignoredApplicationId,
      ...rest
    } = data;

    const updatedActor = await this.baseService.update(
      id,
      {
        ...rest,
        ...(rest.email !== undefined && { email: normalizeEmail(rest.email) }),
        ...(organizationId !== undefined && {
          organizationId: organizationId || null,
        }),
        ...(actorTypeId !== undefined && { actorTypeId }),
      },
      {
        existingEntity: oldActor,
        applicationId,
        include: this.actorInclude,
        metadata: {
          userId: requestorId,
          gender: "de l'acteur",
          getColumn: (entity) =>
            entity.isGroup
              ? ["groupe d'acteur", entity.organization?.path]
                  .filter(Boolean)
                  .join(" ")
              : (entity.actorType?.label ?? ""),
          entity: "actorId",
          fields: {
            lastname: "nom",
            firstname: "prénom",
            email: "adresse électronique",
            isGroup: "groupe",
            "organization.sigle": "organisation",
            "actorType.label": "rôle",
          },
        },
      },
    );

    // findOne lève une exception si l'acteur n'existe pas.
    const changedFieldLabels = this.getChangedFieldLabels(
      oldActor,
      updatedActor,
    );

    await this.sendActorNotificationIfEnabled(
      updatedActor,
      "updated",
      changedFieldLabels,
    );

    return updatedActor;
  }

  private getChangedFieldLabels(
    oldActor: Prisma.ActorGetPayload<{ include: { actorType: true } }>,
    newActor: Prisma.ActorGetPayload<{ include: { actorType: true } }>,
  ): string[] {
    const changes: string[] = [];

    const fieldLabels = {
      firstname: "Prénom",
      lastname: "Nom",
      email: "Adresse électronique",
    } as const;

    type Field = keyof typeof fieldLabels;
    const fields = Object.keys(fieldLabels) as Field[];

    for (const field of fields) {
      const label = fieldLabels[field];
      if (oldActor[field] !== newActor[field]) {
        changes.push(label);
      }
    }

    const fieldActorLabels = {
      label: "Type d'acteur",
    } as const;

    type FieldActor = keyof typeof fieldActorLabels;
    const fieldsActor = Object.keys(fieldActorLabels) as FieldActor[];

    for (const field of fieldsActor) {
      const label = fieldActorLabels[field];
      if (oldActor.actorType?.[field] !== newActor.actorType?.[field]) {
        changes.push(label);
      }
    }

    return changes;
  }

  private static changedFieldLabelsToHtml(labels: string[]): string {
    return labels
      .map(
        (label) =>
          `<p style="margin: 5px 0; font-size: 14px; color: #161616;">• <strong>${label}</strong></p>`,
      )
      .join("");
  }

  public async delete(id: string, applicationId: string, requestorId: string) {
    // Scoping (#2367) : ne supprimer que si l'acteur appartient à l'application de la route.
    const actor = await this.baseService.findOne(id, this.actorInclude);
    if (actor.applicationId !== applicationId) {
      throw new NotFoundException(ACTOR_NOT_FOUND);
    }
    return this.baseService.delete(id, {
      applicationId,
      include: this.actorInclude,
      metadata: {
        userId: requestorId,
        gender: "de l'acteur",
        getColumn: (entity) =>
          entity.isGroup
            ? ["groupe d'acteur", entity.organization?.path]
                .filter(Boolean)
                .join(" ")
            : [entity.actorType?.label, entity.email]
                .filter(Boolean)
                .join(" : "),
        entity: "actorId",
      },
    });
  }

  startSyncActorsFromMaiaInBackground() {
    this.syncAllActorsFromMaia().catch((error: unknown) => {
      const cause = errorKind(error);
      Logger.error(
        `Échec du traitement de synchronisation MAIA des acteurs (${cause}).`,
        ActorService.name,
      );
    });
    return {
      status: "queued" as const,
      message: "Tâche de synchronisation MAIA des acteurs lancée.",
    };
  }

  async syncAllActorsFromMaia() {
    const actors = await this.prisma.actor.findMany({
      where: { email: { not: null }, isGroup: false },
      select: { id: true, email: true },
    });

    for (const actor of actors) {
      try {
        const [
          organizationPath,
          { firstName: firstNameFromMaia, lastName: lastNameFromMaia },
        ] = await Promise.all([
          getOrganizationPathFromMaia(actor.email),
          getFullNameFromMaia(actor.email),
        ]);

        const updateData: Prisma.ActorUpdateInput = {};

        if (firstNameFromMaia) {
          updateData.firstname = firstNameFromMaia;
        }
        if (lastNameFromMaia) {
          updateData.lastname = lastNameFromMaia;
        }
        if (organizationPath) {
          const { organization } =
            await this.findOrCreateOrganizationFromPath(organizationPath);
          updateData.organization = { connect: { id: organization.id } };
        }

        await this.prisma.actor.update({
          where: { id: actor.id },
          data: updateData,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        Logger.warn(
          `Échec de la synchronisation MAIA pour l'acteur ${actor.email}: ${message}`,
        );
      }
    }
  }

  private async findOrCreateOrganizationFromPath(path: string) {
    const orgFromOverride =
      await this.organizationMaiaReferencesService.findOrganizationByMaiaRef(
        path,
      );
    if (orgFromOverride) {
      return { organization: orgFromOverride };
    }

    const existing = await this.prisma.organization.findFirst({
      where: { path },
      select: { id: true },
    });
    if (existing) {
      return { organization: existing };
    }

    const newOrg = await this.prisma.organization.create({
      data: { path },
      select: { id: true },
    });
    return { organization: newOrg };
  }

  // Les effets externes ne doivent partir qu’après validation de la transaction.
  async afterTransfer(
    actors: Pick<
      ActorWithRelations,
      "email" | "firstname" | "lastname" | "applicationId"
    >[],
    applications: { id: string }[],
    userId: string,
  ) {
    for (const { id } of applications) {
      try {
        await this.applicationService.updateApplicationQuality(id);
        await this.applicationService.recordQualityCampaignActions(id, userId);
      } catch (error) {
        Logger.warn(
          `Actor transfer quality refresh failed for ${id}: ${errorKind(error)}`,
        );
      }
    }
    for (const actor of actors) {
      try {
        await this.sendActorNotificationIfEnabled(actor, "updated", [
          "Type d'acteur",
        ]);
      } catch (error) {
        Logger.warn(`Actor transfer notification failed: ${errorKind(error)}`);
      }
    }
  }

  private async sendActorNotificationIfEnabled(
    actor: Pick<
      ActorWithRelations,
      "email" | "firstname" | "lastname" | "applicationId"
    >,
    event: "created" | "updated",
    changedFieldLabels: string[] = [],
  ): Promise<void> {
    if (!actor.email) {
      return;
    }

    const user = await this.prisma.user.findUnique({
      where: { email: actor.email },
      select: { id: true, emailNotificationsEnabled: true },
    });

    const actorName =
      [actor.firstname, actor.lastname].filter(Boolean).join(" ") ||
      actor.email;

    let applicationName: string | undefined;

    if (actor.applicationId) {
      try {
        const application = await this.applicationService.getApplicationById(
          actor.applicationId,
        );
        applicationName = application?.label;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        Logger.warn(
          `Could not fetch application ${actor.applicationId} for email notification: ${message}`,
        );
      }
    }

    const emailNotificationsEnabled = user?.emailNotificationsEnabled ?? true;
    let emailLog = null;

    if (!emailNotificationsEnabled) {
      Logger.log(
        `Email notifications disabled for user ${actor.email}. Skipping notification.`,
      );
    } else if (event === "created") {
      emailLog = await this.emailService.sendActorAddedNotification(
        actor.email,
        actorName,
        applicationName,
      );
    } else {
      emailLog = await this.emailService.sendActorModifiedNotification(
        actor.email,
        actorName,
        applicationName,
        ActorService.changedFieldLabelsToHtml(changedFieldLabels),
      );
    }

    if (user) {
      const changedFieldsSuffix =
        changedFieldLabels.length > 0
          ? ` (${changedFieldLabels.join(", ")})`
          : "";
      const message =
        event === "created"
          ? `Vous avez été ajouté comme acteur${applicationName ? ` sur ${applicationName}` : ""}.`
          : `Vos informations d'acteur${applicationName ? ` sur ${applicationName}` : ""} ont été modifiées${changedFieldsSuffix}.`;
      await this.notificationService.create(
        user.id,
        event === "created"
          ? NotificationType.actor_added
          : NotificationType.actor_modified,
        message,
        {
          link: actor.applicationId
            ? `/applications/${actor.applicationId}`
            : undefined,
          applicationId: actor.applicationId ?? undefined,
          emailLogId: emailLog?.id,
        },
      );
    }
  }
}
