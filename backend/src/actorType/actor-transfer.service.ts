import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { ActorService } from "src/actor/actor.service";
import { normalizeEmail } from "src/common/utils/email.utils";
import { PrismaService } from "src/prisma/prisma.service";
import { defaultEditablePermissions } from "src/roleType/initial-role-permissions";
import {
  auditObject,
  escapeHtml,
  permissionChanges,
} from "src/roleType/permission-history";
import { ActorTypeService } from "./actorType.service";
import type {
  ActorTransferPreviewDto,
  ConfirmActorTransferDto,
  PreviewActorTransferDto,
} from "./dto/actor-transfer.dto";
import type { AffectedApplicationDto } from "./dto/role-reassignment.dto";

const stale = {
  code: "ACTOR_TRANSFER_STALE",
  message: "Review the updated assignments and permissions before confirming.",
};

const typeDetails = {
  id: true,
  label: true,
  code: true,
  isDefault: true,
  roleType: { select: { id: true, permissions: true } },
  appPermissions: true,
} satisfies Prisma.ActorTypeSelect;

type TransferType = Prisma.ActorTypeGetPayload<{ select: typeof typeDetails }>;

function typeName(type: TransferType) {
  return `${type.label} (${type.code || type.id})`;
}

function permissions(type: TransferType) {
  return (
    (type.roleType ? type.roleType.permissions : type.appPermissions[0]) ??
    defaultEditablePermissions
  );
}

const identityFields = {
  applicationId: true,
  isGroup: true,
  organizationId: true,
  email: true,
} as const;

function assignmentKey(
  actor: Prisma.ActorGetPayload<{ select: typeof identityFields }>,
) {
  const identity = actor.isGroup
    ? actor.organizationId
    : normalizeEmail(actor.email);
  // Sans identité fiable ou sans application, deux fiches ne sont pas assimilables.
  return (
    actor.applicationId &&
    identity &&
    JSON.stringify([actor.applicationId, actor.isGroup, identity])
  );
}

@Injectable()
export class ActorTransferService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly types: ActorTypeService,
    private readonly actors: ActorService,
  ) {}

  async list() {
    const rows = await this.prisma.actorType.findMany({
      include: { _count: { select: { actors: true } } },
    });
    return rows.map(({ _count, ...type }) => ({
      ...type,
      actorCount: _count.actors,
    }));
  }

  private async impact(
    tx: Pick<PrismaService, "actorType" | "actor">,
    id: string,
    { targetTypeId, deleteSource }: PreviewActorTransferDto,
  ) {
    const types = await tx.actorType.findMany({
      where: { id: { in: [id, targetTypeId] } },
      select: typeDetails,
    });
    const source = types.find((type) => type.id === id);
    const target = types.find((type) => type.id === targetTypeId);
    if (!source || !target)
      throw new NotFoundException({
        code: "ACTOR_TYPE_NOT_FOUND",
        message: "Actor type not found.",
      });
    if (id === targetTypeId || source.isDefault || target.isDefault) {
      throw new BadRequestException({
        code: "ACTOR_TRANSFER_INVALID",
        message: "Select two different non-default actor types.",
      });
    }

    const actors = await tx.actor.findMany({
      where: { actorTypeId: id },
      select: {
        ...identityFields,
        id: true,
        firstname: true,
        lastname: true,
        application: { select: { id: true, label: true } },
      },
      orderBy: { id: "asc" },
    });
    if (!actors.length)
      throw new ConflictException({
        code: "ACTOR_TRANSFER_EMPTY",
        message: "This actor type has no assignments.",
      });
    const existing = await tx.actor.findMany({
      where: {
        actorTypeId: targetTypeId,
        application: { actors: { some: { actorTypeId: id } } },
      },
      select: identityFields,
    });
    const seen = new Set(existing.map(assignmentKey));
    const conflicts = new Set<string>();
    const byApplication = new Map<string, AffectedApplicationDto>();
    let groups = 0;
    let withoutApplication = 0;
    for (const actor of actors) {
      if (actor.isGroup) groups++;
      const app = actor.application;
      if (!app) {
        withoutApplication++;
        continue;
      }
      const key = assignmentKey(actor);
      if (key && seen.has(key)) conflicts.add(app.label);
      seen.add(key);
      const entry = byApplication.get(app.id) ?? { ...app, assignments: 0 };
      entry.assignments++;
      byApplication.set(app.id, entry);
    }
    const changes = permissionChanges(permissions(source), permissions(target));
    const preview: ActorTransferPreviewDto = {
      source: typeName(source),
      target: typeName(target),
      individuals: actors.length - groups,
      groups,
      withoutApplication,
      applications: [...byApplication.values()].sort((a, b) =>
        a.label.localeCompare(b.label, "fr"),
      ),
      conflicts: [...conflicts],
      gains: changes.filter((c) => c.after).map((c) => c.label),
      losses: changes.filter((c) => !c.after).map((c) => c.label),
      revision: createHash("sha256")
        .update(
          JSON.stringify([
            source,
            target,
            actors,
            deleteSource,
            [...conflicts],
          ]),
        )
        .digest("hex"),
    };
    return { source, target, actors, preview };
  }

  preview(id: string, dto: PreviewActorTransferDto) {
    return this.prisma.$transaction(
      async (tx) => (await this.impact(tx, id, dto)).preview,
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async confirm(id: string, dto: ConfirmActorTransferDto, userId: string) {
    const result = await this.prisma
      .$transaction(
        async (tx) => {
          // Même ordre pour deux transferts inverses. Les FK empêchent un nouveau rattachement pendant l’écriture.
          await tx.$queryRaw`SELECT id FROM "ActorType" WHERE id IN (${id}, ${dto.targetTypeId}) ORDER BY id FOR UPDATE`;
          const { source, target, actors, preview } = await this.impact(
            tx,
            id,
            dto,
          );
          if (preview.revision !== dto.revision)
            throw new ConflictException(stale);
          if (preview.conflicts.length)
            throw new ConflictException({
              code: "ACTOR_TRANSFER_DUPLICATE",
              message: "Resolve duplicate assignments first.",
            });
          await tx.actor.updateMany({
            where: { actorTypeId: id },
            data: { actorTypeId: target.id },
          });
          const description = `Réaffectation de ${escapeHtml(preview.source)} vers ${escapeHtml(preview.target)}`;
          await tx.metadata.createMany({
            data: actors.map((actor) => ({
              action: "update",
              actorId: actor.id,
              applicationId: actor.applicationId,
              createdById: userId,
              description,
            })),
          });
          await tx.metadata.create({
            data: {
              action: "update",
              createdById: userId,
              description,
              permissionAudit: {
                operation: "actorsTransferred",
                objects: [
                  auditObject(source, [
                    {
                      field: "actorTypeId",
                      label: "Identifiant du type",
                      before: id,
                      after: target.id,
                    },
                    {
                      field: "actorTypeLabel",
                      label: `Type pour ${actors.length} affectation(s)`,
                      before: preview.source,
                      after: preview.target,
                    },
                  ]),
                ],
              },
            },
          });
          if (dto.deleteSource)
            await this.types.deleteInTransaction(tx, id, userId);
          return { actors, applications: preview.applications };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      )
      .catch((error) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2034"
        )
          throw new ConflictException(stale);
        throw error;
      });

    // La réponse ne doit pas attendre l’envoi de tous les courriels.
    void this.actors.afterTransfer(result.actors, result.applications, userId);
  }
}
