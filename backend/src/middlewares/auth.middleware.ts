import {
  IMPERSONATION_ADMIN_REQUIRED,
  IMPERSONATION_DIRECT_LOGIN_REQUIRED,
  IMPERSONATION_TARGET_BLOCKED,
  TOKEN_EXPIRED,
} from "src/common/http/error-responses";
import { resolveCorrelationId } from "src/common/http/correlation-id";
import {
  ForbiddenException,
  Inject,
  Injectable,
  NestMiddleware,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigType } from "@nestjs/config";
import { Roles, ServiceTokenMode } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import {
  JWTPayload,
  errors,
  createRemoteJWKSet,
  decodeJwt,
  jwtVerify,
} from "jose";
import {
  AuthLevelEvaluation,
  evaluateAuthLevel,
  isDowngraded,
} from "src/auth-level/auth-level";
import { UserinfoClaimsResolver } from "src/auth-level/userinfo-claims";
import { createUserinfoJwtVerifier } from "src/auth-level/userinfo-jwt-verifier";
import {
  authLevelConfig,
  jwtValidationConfig,
  oidcConfig,
} from "src/config/configs";
import { principalToPermissions } from "src/permissions/role-to-permissions";
import { delegateToService } from "src/permissions/delegated-auth";
import { impersonateWithinCeiling } from "src/permissions/impersonation-auth";
import { TokenService } from "src/token/token.service";
import { API_TOKEN, SERVICE_TOKEN_MODE } from "src/token/domain/token.entity";
import { Requestor, UserEntity, UserType } from "src/user/entities/user.entity";
import { ScopePermissionsException } from "src/user/errors/scope-permissions.exception";
import { ScopedPermissionService } from "src/user/scope-permission/scoped-permission.service";
import { UserConnexionLogService } from "src/user/user-connexion-log.service";
import { UserService } from "src/user/user.service";
import { API_KEY_HEADER, IMPERSONATE_HEADER } from "src/utils/constants.util";
import { LoggerService } from "src/logger/logger.service";
import { MaintenanceService } from "src/maintenance/maintenance.service";

declare module "express" {
  export interface Request {
    user?: Requestor | null;
    /// Administrateur réel lorsqu'une impersonation est en cours.
    impersonator?: Requestor | null;
  }
}

@Injectable()
export class AuthMiddleware implements NestMiddleware {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;
  /** #1985 : repli userinfo quand le claim de mode manque sur l'access token. */
  private readonly userinfo?: UserinfoClaimsResolver;

  constructor(
    @Inject(oidcConfig.KEY)
    private readonly oidc: ConfigType<typeof oidcConfig>,
    private readonly userService: UserService,
    private readonly scopedPermissionService: ScopedPermissionService,
    private readonly tokenService: TokenService,
    private readonly userConnexionLogService: UserConnexionLogService,
    private readonly logger: LoggerService,
    private readonly maintenanceService: MaintenanceService,
    @Inject(authLevelConfig.KEY)
    private readonly authLevel: ConfigType<typeof authLevelConfig>,
    @Inject(jwtValidationConfig.KEY)
    private readonly jwtValidation: ConfigType<typeof jwtValidationConfig>,
  ) {
    this.jwks = createRemoteJWKSet(new URL(this.oidc.jwksUrl));
    const { mode, claim, idpClaim, userinfo } = this.authLevel;
    if (mode !== "off" && claim && userinfo.enabled) {
      this.userinfo = new UserinfoClaimsResolver({
        url: userinfo.url,
        discoveryUrl: this.oidc.configUrl,
        claimNames: idpClaim ? [claim, idpClaim] : [claim],
        clientId: this.oidc.clientId,
        timeoutMs: userinfo.timeoutMs,
        verifyJwt: createUserinfoJwtVerifier(this.jwks, userinfo.hmac),
        requireSignedResponse: !!userinfo.hmac,
        onError: (message) => this.logger.warn(message),
      });
    }
  }

  async use(req: Request, res: Response, next: NextFunction) {
    try {
      const maintenanceMode =
        req.maintenanceMode ?? (await this.maintenanceService.isActive());
      const authorization =
        req.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
      const token = req.headers[API_KEY_HEADER];
      if (token !== undefined && (typeof token !== "string" || !token.trim())) {
        throw new UnauthorizedException({
          code: "INVALID_API_TOKEN",
          message: "Invalid API token.",
        });
      }

      // #2372/#1988 : seule la connexion JWT directe permet l'impersonation.
      // Ajouter Authorization à un token machine/personnel ne change pas son
      // identité ; même le JWT vérifié d'un token délégué ne permet pas d'impersonner.
      const authenticatedByJwt = !token && !!authorization;

      let user: UserEntity | null = null;
      let serviceUser: UserEntity | undefined;
      // Le JWT humain reste soumis au contrôle #1985 lorsqu'il accompagne
      // un token délégué (#1988). Les modes machine et personnel restent autonomes.
      let evaluation: AuthLevelEvaluation | undefined;

      if (typeof token === "string") {
        const tokenUser = await this.tokenService.findUserByToken(token, {
          readOnly: maintenanceMode,
        });
        const apiToken = tokenUser?.[API_TOKEN];
        if (apiToken) this.logApiTokenCall(req, res, apiToken);
        user = tokenUser;
        if (
          user?.type === UserType.bot &&
          !user.isBlocked &&
          tokenUser[SERVICE_TOKEN_MODE] === ServiceTokenMode.delegated
        ) {
          serviceUser = user;
          if (!authorization) {
            throw new UnauthorizedException({
              code: "USER_JWT_REQUIRED",
              message: "A service token requires the user's JWT.",
            });
          }
        }
      }
      if (authorization && (!token || serviceUser)) {
        const payload = await this.verifyAccessToken(authorization);
        const email = payload.email;
        if (typeof email !== "string" || !email.trim()) {
          throw new UnauthorizedException({
            code: "USER_IDENTITY_MISSING",
            message: "User identity is missing.",
          });
        }
        evaluation = await this.evaluateLevel(authorization, payload);
        // Un système tiers ne peut pas inscrire automatiquement ses utilisateurs.
        user =
          maintenanceMode || serviceUser
            ? await this.userService.findByEmailWithRelations(email)
            : await this.userService.findOrCreateByEmail(email);
        if (user?.type !== UserType.human) user = null;
      }

      if (!user) {
        res.status(401);
        res.json({
          statusCode: 401,
          code: "AUTHENTICATION_FAILED",
          message: "Authentication failed.",
          correlationId: resolveCorrelationId(req, res),
        });
        return;
      }

      if (user.isBlocked) {
        // 403 (et non 401) : la session SSO est valide, mais l'accès a été explicitement
        // bloqué par un administrateur. Un 401 déclencherait une boucle de ré-authentification
        // côté front (cf. init-clients.ts), inutile puisque Keycloak laisserait passer à nouveau.
        res.status(403);
        res.json({
          statusCode: 403,
          code: "ACCOUNT_BLOCKED",
          correlationId: resolveCorrelationId(req, res),
          blocked: true,
          message: "Your access has been blocked. Contact an administrator.",
        });
        return;
      }

      // #1985 : Passage2 peut encore accepter Windows sans second facteur. En
      // enforce, aucune route protégée, même en lecture, ne doit alors être appelée.
      const downgraded =
        evaluation !== undefined && isDowngraded(evaluation, this.authLevel);
      const impersonateUserId = req.headers[IMPERSONATE_HEADER] as
        | string
        | undefined;
      if (serviceUser && impersonateUserId) {
        throw new ForbiddenException(IMPERSONATION_DIRECT_LOGIN_REQUIRED);
      }
      if (downgraded) {
        if (impersonateUserId && authenticatedByJwt) {
          this.logger.warn(
            `[AuthLevel] Impersonation refusée en session faible : ${user.email} → ${impersonateUserId} (${evaluation.reason})`,
          );
          if (!maintenanceMode) {
            await this.userService.stopImpersonation(
              user.id,
              impersonateUserId,
            );
          }
        }
        if (!maintenanceMode) {
          const logged = await this.userConnexionLogService.log(
            user.id,
            evaluation,
          );
          if (logged?.created)
            this.logFirstConnexionOfTheDay(user, evaluation, true);
        }
        // 403 typé : un 401 relancerait automatiquement la même connexion SSO.
        // Aucune identité, permission, organisation ou valeur brute n'est exposée.
        res.status(403);
        res.json({
          statusCode: 403,
          code: "STRONG_AUTH_REQUIRED",
          correlationId: resolveCorrelationId(req, res),
          strongAuthRequired: true,
          message:
            "Strong authentication (agent card or two-factor authentication) is required to access the application.",
          authLevel: {
            level: evaluation.level,
            downgraded: true,
            reason: evaluation.reason,
          },
        });
        return;
      }

      // L'utilisateur réellement authentifié (avant toute impersonation).
      const authenticatedUser: Requestor = {
        ...(serviceUser
          ? delegateToService(user, serviceUser)
          : { ...user, permissions: principalToPermissions(user) }),
        authLevel:
          evaluation && this.authLevel.mode !== "off"
            ? { level: evaluation.level, downgraded, reason: evaluation.reason }
            : undefined,
      };
      req.user = authenticatedUser;

      // Impersonation : un administrateur peut se faire passer pour un autre
      // utilisateur en fournissant son identifiant via un header dédié. Seule
      // l'authentification humaine (JWT) y donne droit, pas les tokens API.
      if (impersonateUserId && authenticatedByJwt) {
        req.user = await this.resolveImpersonatedUser(
          authenticatedUser,
          impersonateUserId,
        );
        req.impersonator = authenticatedUser;
      }

      // On journalise toujours la connexion de l'utilisateur réellement
      // authentifié, jamais celle de la cible impersonnée.
      if (!maintenanceMode) {
        const logged = await this.userConnexionLogService.log(
          authenticatedUser.id,
          evaluation,
        );
        if (logged?.created) {
          this.logFirstConnexionOfTheDay(user, evaluation, downgraded);
        }
      }

      next();
    } catch (error) {
      this.logger.error(error);

      if (
        error instanceof UnauthorizedException ||
        error instanceof ForbiddenException ||
        error instanceof NotFoundException ||
        error instanceof ScopePermissionsException
      ) {
        throw error;
      }

      if (error instanceof errors.JWTExpired) {
        throw new UnauthorizedException(TOKEN_EXPIRED);
      }
      throw new UnauthorizedException({
        code: "AUTHENTICATION_FAILED",
        message: "Authentication failed.",
      });
    }
  }

  /** Même profil de JWT humain pour une connexion directe ou un service délégué. */
  private async verifyAccessToken(token: string): Promise<JWTPayload> {
    if (this.jwtValidation.disabled) return decodeJwt(token);

    const { payload } = await jwtVerify(token, this.jwks, {
      issuer: this.oidc.issuer,
      audience: this.oidc.audiences,
      requiredClaims: ["exp", "sub", "email"],
    });
    // Le sujet est opaque : il ne doit pas être comparé à l'email ni à l'id RefApp.
    if (typeof payload.sub !== "string" || !payload.sub.trim()) {
      throw new UnauthorizedException({
        code: "USER_SUBJECT_MISSING",
        message: "User subject is missing.",
      });
    }
    return payload;
  }

  /**
   * Évalue le niveau d'authentification sur l'access token, puis, si le claim de mode y manque et
   * que le repli est activé, sur les claims lus à l'endpoint userinfo avec ce même jeton (#1985).
   * Les claims userinfo ne comblent que ce qui manque : ils ne peuvent qu'ajouter une preuve.
   */
  private async evaluateLevel(
    accessToken: string,
    payload: JWTPayload,
  ): Promise<AuthLevelEvaluation> {
    const evaluation = evaluateAuthLevel(payload, this.authLevel);
    if (
      !this.userinfo ||
      (evaluation.reason !== "claim-missing" &&
        evaluation.reason !== "untrusted-idp" &&
        evaluation.reason !== "trusted-idp")
    ) {
      return evaluation;
    }
    const claims = await this.userinfo.resolve(accessToken, payload);
    // Les claims userinfo ne comblent que ce qui manque sur le jeton signé : une valeur
    // présente sur le jeton (ex. le fournisseur d'origine) n'est jamais remplacée.
    const merged: JWTPayload = { ...payload };
    let filled = false;
    for (const [name, value] of Object.entries(claims)) {
      if (merged[name] === undefined) {
        merged[name] = value;
        filled = true;
      }
    }
    if (!filled) return evaluation;
    return { ...evaluateAuthLevel(merged, this.authLevel), source: "userinfo" };
  }

  /**
   * #3021 : une ligne par appel fait avec un token reconnu, comptée dans Grafana (Loki).
   * Écrite à la fin de la réponse pour connaître le statut, refus compris. L'id distingue
   * deux tokens de même nom ; la valeur du token n'est jamais journalisée.
   */
  private logApiTokenCall(
    req: Request,
    res: Response,
    apiToken: { id: string; name: string },
  ) {
    res.once("finish", () =>
      this.logger.info(
        {
          tokenId: apiToken.id,
          tokenName: apiToken.name,
          method: req.method,
          url: req.originalUrl,
          statusCode: res.statusCode,
        },
        "api_token_call",
      ),
    );
  }

  /**
   * Une ligne de log applicatif par utilisateur, par jour et par contexte (jamais par
   * requête) : en `observe`, c'est le canal de mesure qui dit ce que le fournisseur
   * d'identité transmet réellement ; en `enforce`, le refus d'accès est journalisé
   * pour tous les rôles, y compris les visiteurs.
   */
  private logFirstConnexionOfTheDay(
    user: UserEntity,
    evaluation: AuthLevelEvaluation | undefined,
    downgraded: boolean,
  ) {
    if (!evaluation || this.authLevel.mode === "off") return;
    const details = `user=${user.email} level=${evaluation.level} reason=${evaluation.reason} method=${evaluation.claimValue ?? "-"} idp=${evaluation.idp ?? "-"} source=${evaluation.source ?? "jeton"} role=${user.role}`;
    if (this.authLevel.mode === "observe") {
      this.logger.log(`[AuthLevel] ${details}`);
      return;
    }
    if (downgraded) {
      this.logger.warn(`[AuthLevel] Accès refusé : ${details}`);
    }
  }

  private async resolveImpersonatedUser(
    admin: Requestor,
    targetUserId: string,
  ): Promise<Requestor> {
    if (admin.role !== Roles.ADMIN) {
      throw new ForbiddenException(IMPERSONATION_ADMIN_REQUIRED);
    }

    const target = await this.userService.findByIdWithRelations(targetUserId);
    if (!target || target.type === UserType.bot) {
      throw new NotFoundException({
        code: "IMPERSONATION_TARGET_NOT_FOUND",
        message: "The user to impersonate was not found.",
      });
    }
    if (target.isBlocked) {
      throw new ForbiddenException(IMPERSONATION_TARGET_BLOCKED);
    }

    // Contrôle de périmètre ICI et pas seulement dans startImpersonation :
    // c'est ce middleware qui applique l'identité à chaque requête, et le
    // header peut être posé sans jamais passer par l'endpoint dédié (#2217).
    await this.scopedPermissionService.assertCanImpersonate(
      targetUserId,
      admin,
    );

    return impersonateWithinCeiling(admin, target);
  }
}
