import { createHash } from "node:crypto";
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "src/prisma/prisma.service";
import { defaultEditablePermissions } from "src/roleType/initial-role-permissions";
import {
  assignmentAudit,
  escapeHtml,
  MATRIX_HISTORY_DESCRIPTION_PREFIX,
  PERM_FIELDS,
} from "src/roleType/permission-history";
import {
  ConfirmRoleDto,
  RoleReassignmentPreviewDto,
} from "./dto/role-reassignment.dto";

const stalePreview = {
  code: "ROLE_REASSIGNMENT_STALE",
  message: "Review the updated permissions and assignments before confirming.",
};

const roleSelect = {
  id: true,
  code: true,
  label: true,
  permissions: true,
} as const;

@Injectable()
export class RoleReassignmentService {
  constructor(private readonly prisma: PrismaService) {}

  private async impact(
    tx: Pick<PrismaService, "actorType" | "roleType" | "application">,
    id: string,
    roleTypeId: string,
  ) {
    const type = await tx.actorType.findUnique({
      where: { id },
      include: { roleType: { select: roleSelect }, appPermissions: true },
    });
    if (!type)
      throw new NotFoundException({
        code: "ACTOR_TYPE_NOT_FOUND",
        message: "Actor type not found.",
      });
    if (type.roleTypeId === roleTypeId)
      throw new ConflictException({
        code: "ROLE_ALREADY_ASSIGNED",
        message: "This role is already assigned.",
      });
    const role = await tx.roleType.findUnique({
      where: { id: roleTypeId },
      select: roleSelect,
    });
    if (!role)
      throw new NotFoundException({
        code: "ROLE_TYPE_NOT_FOUND",
        message: "Role type not found.",
      });

    const before =
      (type.roleType ? type.roleType.permissions : type.appPermissions[0]) ??
      defaultEditablePermissions;
    const after = role.permissions ?? defaultEditablePermissions;
    const gains: string[] = [];
    const losses: string[] = [];
    for (const key of Object.keys(
      PERM_FIELDS,
    ) as (keyof typeof PERM_FIELDS)[]) {
      if (before[key] !== after[key])
        (after[key] ? gains : losses).push(PERM_FIELDS[key]);
    }
    const actors = { actorTypeId: id };
    const rows = await tx.application.findMany({
      where: { actors: { some: actors } },
      select: {
        id: true,
        label: true,
        _count: { select: { actors: { where: actors } } },
      },
      orderBy: [{ label: "asc" }, { id: "asc" }],
    });
    const applications = rows.map(({ id, label, _count }) => ({
      id,
      label,
      assignments: _count.actors,
    }));
    const currentRole = type.roleType
      ? `${type.roleType.label} (${type.roleType.code})`
      : "Matrice propre au type d’acteur";
    const nextRole = `${role.label} (${role.code})`;
    const impact = { currentRole, nextRole, gains, losses, applications };
    const revision = createHash("sha256")
      .update(JSON.stringify([id, type.roleTypeId, roleTypeId, impact]))
      .digest("hex");
    return { type, role, preview: { ...impact, revision } };
  }

  async preview(
    id: string,
    roleTypeId: string,
  ): Promise<RoleReassignmentPreviewDto> {
    return this.prisma.$transaction(
      async (tx) => (await this.impact(tx, id, roleTypeId)).preview,
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async confirm(id: string, dto: ConfirmRoleDto, userId: string) {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          const { type, role, preview } = await this.impact(
            tx,
            id,
            dto.roleTypeId,
          );
          if (preview.revision !== dto.revision)
            throw new ConflictException(stalePreview);
          await tx.actorType.update({
            where: { id },
            data: { roleTypeId: dto.roleTypeId },
          });
          await tx.metadata.create({
            data: {
              action: "update",
              permissionAudit: assignmentAudit(type, type.roleType, role),
              createdById: userId,
              description: [
                MATRIX_HISTORY_DESCRIPTION_PREFIX,
                `Type d’acteur ${escapeHtml(type.label)} (${escapeHtml(id)})`,
                `${escapeHtml(preview.currentRole)} → ${escapeHtml(preview.nextRole)}`,
                ...preview.gains.map((label) => `+ ${label}`),
                ...preview.losses.map((label) => `− ${label}`),
              ].join("\n"),
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      )
        throw new ConflictException(stalePreview);
      throw error;
    }
  }
}
