import { Injectable, NestMiddleware } from "@nestjs/common";
import { Permission, Roles } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import { LoggerService } from "src/logger/logger.service";
import { globalPermissions } from "src/permissions/delegated-auth";
import { PrismaService } from "src/prisma/prisma.service";
import { Requestor } from "src/user/entities/user.entity";

// Le principal effectif tient déjà compte des délégations et de
// l’impersonation. Ne pas reconstruire ces droits à la lecture du journal.
function technologyAccess(user: Requestor) {
  const delegated =
    user.role !== Roles.ADMIN &&
    globalPermissions(user).includes(Permission.TechnologyList);
  return {
    accessRole: user.role,
    accessPermission: delegated ? Permission.TechnologyList : null,
    accessScope:
      user.scopeOrganization?.path || user.scopeOrganizationId || null,
  };
}

/**
 * Journal centralisé des mutations et des accès à Technologies (#2224, US-23).
 * Enregistre l'identité effective et, le cas échéant,
 * l'administrateur réel derrière une impersonation (rattachée à sa session).
 *
 * Branché APRÈS AuthMiddleware (qui pose `req.user` / `req.impersonator`).
 * L'écriture se fait sur l'évènement `finish` de la réponse : le code de
 * statut final est connu (y compris les refus 4xx des guards) et la requête
 * n'est jamais ralentie ni mise en échec par la journalisation.
 */
@Injectable()
export class ActionLogMiddleware implements NestMiddleware {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: LoggerService,
  ) {}

  use(req: Request, res: Response, next: NextFunction) {
    res.on("finish", () => {
      const user = req.user;
      // Pas d'utilisateur résolu (401 d'authentification) : rien à attribuer.
      if (!user) {
        return;
      }
      void this.record(req, res, user, req.impersonator ?? null);
    });

    next();
  }

  private async record(
    req: Request,
    res: Response,
    user: Requestor,
    impersonator: Requestor | null,
  ): Promise<void> {
    try {
      let impersonationLogId: string | null = null;
      if (impersonator) {
        const openSession = await this.prisma.impersonationLog.findFirst({
          where: {
            adminId: impersonator.id,
            targetId: user.id,
            endedAt: null,
          },
          orderBy: { startedAt: "desc" },
          select: { id: true },
        });
        impersonationLogId = openSession?.id ?? null;
      }

      await this.prisma.actionLog.create({
        data: {
          method: req.method,
          path: (req.originalUrl ?? req.url).split("?")[0],
          statusCode: res.statusCode,
          userId: user.id,
          ...(req.method === "GET" && technologyAccess(user)),
          impersonatorId: impersonator?.id ?? null,
          impersonationLogId,
        },
      });
    } catch (error) {
      // La journalisation ne doit jamais faire échouer la requête.
      this.logger.error(
        "[ActionLog] Échec de journalisation d'une action",
        error,
      );
    }
  }
}
