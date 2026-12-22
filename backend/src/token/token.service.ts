import { TOKEN_EXPIRED } from "src/common/http/error-responses";
import {
  ConflictException,
  UnauthorizedException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  Permission,
  Prisma,
  Roles,
  ServiceTokenMode,
  UserType,
} from "@prisma/client";
import { createHash } from "node:crypto";
import { StepDownException } from "src/auth-level/step-down.exception";
import { DELEGATED_AUTH } from "src/permissions/delegated-auth";
import { IMPERSONATION_AUTH } from "src/permissions/impersonation-auth";
import { CheckPermissions } from "src/common/service/check-permissions.service";
import { requestContext } from "src/common/request-context";
import { PrismaService } from "src/prisma/prisma.service";
import { Requestor } from "src/user/entities/user.entity";
import { ScopedPermissionService } from "src/user/scope-permission/scoped-permission.service";
import { generateRandomPassword, stringToSlug } from "src/utils/functions";
import { TokenStatus } from "./domain/token-status.entity";
import {
  API_TOKEN,
  TOKEN_ACCOUNT_ROLE,
  NewTokenEntity,
  SERVICE_TOKEN_MODE,
  TokenPrincipal,
} from "./domain/token.entity";
import {
  ExposedTokenDto,
  TokenDto,
  TokenKind,
  TokenOwnerDto,
} from "./dto/token.dto";
import {
  isNewTokenInvalid,
  isRequestorAllowedToUpdateToken,
  isTokenInvalid,
} from "./use-cases/token-control.use-case";
const TOKEN_REGENERATE_FORBIDDEN = {
  code: "TOKEN_REGENERATE_FORBIDDEN",
  message: "Token not found or insufficient permission to regenerate it.",
};

const ACTIVE_TOKEN_LIMIT = 5;

const TOKEN_INCLUDE = {
  createdBy: true,
  userImpersonate: { include: { scopeOrganization: true } },
} satisfies Prisma.TokenInclude;

@Injectable()
export class TokenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checkPermissions: CheckPermissions,
    private readonly scopedPermissionService: ScopedPermissionService,
  ) {}

  async list({ requestor }: { requestor?: Requestor }): Promise<TokenDto[]> {
    const where: Prisma.TokenWhereInput = {
      status: {
        not: "revoked",
      },
    };

    if (requestor?.id) {
      where.createdById = requestor.id;
    }

    const tokens = await this.prisma.token.findMany({
      where,
      include: TOKEN_INCLUDE,
      omit: { hash: true },
    });

    return tokens.map((token) => this.toDto(token));
  }

  async listPaginated({
    kind,
    page,
    pageSize,
  }: {
    kind?: (typeof TokenKind)[keyof typeof TokenKind];
    page?: number;
    pageSize?: number;
  }): Promise<{ results: TokenDto[]; total: number }> {
    const where: Prisma.TokenWhereInput = {
      status: {
        not: "revoked",
      },
    };

    if (kind) {
      where.userImpersonate = {
        type: kind === TokenKind.service ? UserType.bot : UserType.human,
      };
    }

    const [tokens, total] = await Promise.all([
      this.prisma.token.findMany({
        where,
        include: TOKEN_INCLUDE,
        omit: { hash: true },
        orderBy: { createdAt: "desc" },
        ...(pageSize ? { skip: (page ?? 0) * pageSize, take: pageSize } : {}),
      }),
      this.prisma.token.count({ where }),
    ]);

    return { results: tokens.map((token) => this.toDto(token)), total };
  }

  async create(
    requestor: Requestor,
    personal: boolean,
    data: NewTokenEntity,
  ): Promise<ExposedTokenDto> {
    if (!requestor) {
      throw new ForbiddenException({
        code: "TOKEN_LOGIN_REQUIRED",
        message: "Sign in to create a token.",
      });
    }
    if (
      requestor[DELEGATED_AUTH] ||
      requestor[IMPERSONATION_AUTH] ||
      requestor.type === UserType.bot
    ) {
      throw new ForbiddenException({
        code: "TOKEN_DIRECT_LOGIN_REQUIRED",
        message: "Creating a token requires a direct human login.",
      });
    }
    // #1985 : `createPersonal` fige `Token.role = requestor.role`. En session faible, le rôle
    // rétrogradé serait figé VISITOR à vie (jeton silencieusement inutile) — et un jeton est un
    // secret durable qui contourne ensuite tout contrôle de niveau d'authentification (canal
    // `x-refapp-token`, jamais évalué). On refuse donc explicitement, avant tout accès Prisma.
    if (personal && requestor.authLevel?.downgraded) {
      throw new StepDownException("personal-token");
    }
    const hasPermission = await this.checkPermissions.can(
      [Permission.GlobalAdminManage],
      requestor,
    );
    if (!personal && !hasPermission) {
      throw new ForbiddenException({
        code: "SERVICE_TOKEN_ADMIN_REQUIRED",
        message: "Only administrators can create service tokens.",
      });
    }
    if (!personal) {
      await this.scopedPermissionService.assertCanAssignScopeToNewPrincipal(
        data.scopeOrganizationId,
        requestor,
      );
    }
    const existingTokens = await this.list({ requestor });
    const tokenCount = existingTokens.length;
    if (tokenCount >= ACTIVE_TOKEN_LIMIT) {
      throw new ConflictException({
        code: "ACTIVE_TOKEN_LIMIT_REACHED",
        message: `The limit of ${ACTIVE_TOKEN_LIMIT} active tokens has been reached. You have ${tokenCount}. Revoke an unused token before creating another.`,
        params: { limit: ACTIVE_TOKEN_LIMIT, count: tokenCount },
      });
    }

    const invalidReason = isNewTokenInvalid(data);
    if (invalidReason) {
      throw invalidReason;
    }

    const serviceMode = personal
      ? ServiceTokenMode.machine
      : (data.serviceMode ?? ServiceTokenMode.machine);
    const password = generateRandomPassword(48);
    const hash = this.generateHash(password, serviceMode);

    let userIdImpersonate = personal ? requestor.id : undefined;
    if (!userIdImpersonate) {
      const nameSlug = stringToSlug(data.name);
      const user = await this.prisma.user.create({
        data: {
          email: `${nameSlug}-${Date.now()}@bot.internal`,
          role: data.role || Roles.VISITOR,
          type: UserType.bot,
          additionalPermissions: [...new Set(data.additionalPermissions ?? [])],
          scopeOrganizationId: data.scopeOrganizationId || null,
        },
      });
      userIdImpersonate = user.id;
    }

    const token = await this.prisma.token.create({
      data: {
        createdAt: new Date(),
        updatedAt: new Date(),
        createdById: requestor.id,
        name: data.name,
        description: data.description,
        expiresAt: data.expiresAt,
        role: data.role,
        serviceMode,
        userIdImpersonate,
        status: TokenStatus.active,
        hash,
      },
      include: TOKEN_INCLUDE,
      omit: { hash: true },
    });

    return {
      ...this.toDto(token),
      password,
    };
  }

  delete = async (requestor: Requestor, id: string): Promise<void> => {
    const token = await this.prisma.token.findUnique({
      where: { id },
      include: TOKEN_INCLUDE,
      omit: { hash: true },
    });

    const hasPermission = await this.checkPermissions.can(
      [Permission.GlobalAdminManage],
      requestor,
    );
    if (!isRequestorAllowedToUpdateToken(hasPermission, token, requestor)) {
      throw new NotFoundException({
        code: "TOKEN_DELETE_FORBIDDEN",
        message: "Token not found or insufficient permission to delete it.",
      });
    }
    await this.prisma.token.update({
      where: { id },
      data: {
        status: TokenStatus.revoked,
        updatedAt: new Date(),
      },
    });
  };

  async findUserByToken(
    tokenHeader: string,
    options: { readOnly?: boolean } = {},
  ): Promise<TokenPrincipal | null> {
    const findByHash = (hash: string) =>
      this.prisma.token.findUnique({
        where: { hash },
        include: TOKEN_INCLUDE,
        omit: { hash: true },
      });
    const token =
      (await findByHash(this.generateHash(tokenHeader))) ??
      (await findByHash(
        this.generateHash(tokenHeader, ServiceTokenMode.delegated),
      ));

    const isInvalid = isTokenInvalid(token);
    if (isInvalid === "undetectedExpired" && !options.readOnly) {
      // Handle undetected expired token case
      await this.prisma.token.updateMany({
        // Ne pas écraser une régénération ou une révocation survenue depuis la lecture.
        where: {
          id: token.id,
          status: TokenStatus.active,
          expiresAt: token.expiresAt,
        },
        data: {
          status: TokenStatus.expired,
          updatedAt: new Date(),
        },
      });
    }
    if (isInvalid === "undetectedExpired" || isInvalid === "expired") {
      throw new UnauthorizedException(TOKEN_EXPIRED);
    }
    if (isInvalid) {
      return null;
    }

    // La relation est obligatoire en base et chargée par TOKEN_INCLUDE.
    const userImpersonate = token.userImpersonate;

    const roleOrder: Record<Roles, number> = {
      [Roles.VISITOR]: 0,
      [Roles.READER]: 1,
      [Roles.CONTRIBUTOR]: 2,
      [Roles.ADMIN]: 3,
    };
    const minRole = (a: Roles, b: Roles): Roles =>
      roleOrder[a] <= roleOrder[b] ? a : b;

    const effectiveRole = minRole(
      token.role ?? Roles.VISITOR,
      userImpersonate.role,
    );

    // #2504 : le rôle effectif est plafonné par celui du jeton ; les permissions déléguées du
    // compte impersonné suivent la même règle — un jeton émis plus faible que son compte ne les
    // porte pas, sinon le plafond était contournable (ex. DataExport via un jeton VISITOR).
    const isCapped = roleOrder[effectiveRole] < roleOrder[userImpersonate.role];

    return {
      ...userImpersonate,
      role: effectiveRole,
      additionalPermissions: isCapped
        ? []
        : userImpersonate.additionalPermissions,
      [TOKEN_ACCOUNT_ROLE]: userImpersonate.role,
      [SERVICE_TOKEN_MODE]: token.serviceMode,
      [API_TOKEN]: { id: token.id, name: token.name },
    };
  }

  async regenerate(
    requestor: Requestor,
    id: string,
    expiresAt: Date,
  ): Promise<ExposedTokenDto> {
    if (
      requestor[DELEGATED_AUTH] ||
      requestor[IMPERSONATION_AUTH] ||
      requestContext.getStore()?.impersonatorId ||
      requestor.type === UserType.bot
    ) {
      throw new ForbiddenException({
        code: "TOKEN_REGENERATE_DIRECT_LOGIN_REQUIRED",
        message: "Regenerating a token requires a direct human login.",
      });
    }
    const token = await this.prisma.token.findUnique({
      where: { id },
      include: TOKEN_INCLUDE,
      omit: { hash: true },
    });

    const hasPermission = await this.checkPermissions.can(
      [Permission.GlobalAdminManage],
      requestor,
    );
    if (!isRequestorAllowedToUpdateToken(hasPermission, token, requestor)) {
      throw new NotFoundException(TOKEN_REGENERATE_FORBIDDEN);
    }
    const invalidReason = isNewTokenInvalid({ expiresAt });
    if (invalidReason) {
      throw invalidReason;
    }
    const password = generateRandomPassword(48);

    const newToken = await this.prisma.token
      .update({
        // Une révocation concurrente doit rester définitive, même après cette lecture.
        where: { id: token.id, status: { not: TokenStatus.revoked } },
        data: {
          hash: this.generateHash(password, token.serviceMode),
          expiresAt,
          status: TokenStatus.active,
          updatedAt: new Date(),
        },
        include: TOKEN_INCLUDE,
        omit: { hash: true },
      })
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2025"
        ) {
          throw new NotFoundException(TOKEN_REGENERATE_FORBIDDEN);
        }
        throw error;
      });

    return {
      ...this.toDto(newToken),
      password,
    };
  }

  generateHash(
    token: string,
    serviceMode: ServiceTokenMode = ServiceTokenMode.machine,
  ): string {
    const hash = createHash("sha512").update(token).digest("hex");
    // Un ancien backend ignore serviceMode et cherche seulement SHA512(secret).
    // Le préfixe empêche qu'il accepte un jeton délégué pendant un déploiement
    // progressif ou un retour arrière, y compris après régénération du jeton.
    return serviceMode === ServiceTokenMode.delegated
      ? `delegated:${hash}`
      : hash;
  }

  private toDto(
    token: Prisma.TokenGetPayload<{
      include: typeof TOKEN_INCLUDE;
      omit: { hash: true };
    }>,
  ): TokenDto {
    const toOwner = (user: { id: string; email: string }): TokenOwnerDto => ({
      id: user.id,
      email: user.email,
    });

    return {
      ...token,
      expiresAt: token.expiresAt.toISOString(),
      kind:
        token.userImpersonate.type === UserType.bot
          ? TokenKind.service
          : TokenKind.personal,
      createdBy: toOwner(token.createdBy),
      userImpersonate: toOwner(token.userImpersonate),
      scopeOrganization: token.userImpersonate.scopeOrganization,
    };
  }
}
