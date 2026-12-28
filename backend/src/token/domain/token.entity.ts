import type { UserEntity } from "src/user/entities/user.entity";
import type { TokenStatus } from "./token-status.entity";
import { Permission, Roles, ServiceTokenMode } from "@prisma/client";

/** Mode lu en base : interne à l'authentification, jamais sérialisé dans users/me. */
export const SERVICE_TOKEN_MODE = Symbol("service-token-mode");

/** Jeton reconnu (#3021) : sert au log `api_token_call`, jamais sérialisé. */
export const API_TOKEN = Symbol("api-token");

/** Rôle du compte avant plafonnement, utilisé uniquement pour restreindre le périmètre. */
export const TOKEN_ACCOUNT_ROLE = Symbol("token-account-role");

export type TokenPrincipal = UserEntity & {
  [TOKEN_ACCOUNT_ROLE]: Roles;
  [SERVICE_TOKEN_MODE]: ServiceTokenMode;
  [API_TOKEN]: { id: string; name: string };
};

export class TokenEntity {
  id: string;
  role?: Roles;
  description: string;
  name: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
  status: keyof typeof TokenStatus;
  userImpersonate?: UserEntity | null;
  createdBy: UserEntity;
  hash?: never;
}

export class ExposedTokenEntity extends TokenEntity {
  password: string;
}

export type NewTokenEntity = Pick<
  TokenEntity,
  "name" | "description" | "expiresAt" | "role"
> & {
  /** Organisation de périmètre pour le compte de service créé (ignorée pour les tokens personnels). */
  scopeOrganizationId?: string | null;
  /** Ignoré pour un token personnel. */
  serviceMode?: ServiceTokenMode;
  /** Capacités du compte de service (ignorées pour les tokens personnels). */
  additionalPermissions?: Permission[];
};
