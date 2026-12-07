import { BadRequestException } from "@nestjs/common";
import type { Requestor } from "src/user/entities/user.entity";
import { UserType } from "src/user/entities/user.entity";
import { TokenStatus } from "../domain/token-status.entity";
import type { TokenEntity } from "../domain/token.entity";

export const tokenInvalidReason = {
  notFound: "notFound",
  expired: "expired",
  undetectedExpired: "undetectedExpired",
  revoked: "revoked",
  notActive: "notActive",
} as const;

export function isTokenInvalid(
  token?: TokenEntity,
): keyof typeof tokenInvalidReason | false {
  if (!token) {
    return "notFound";
  }
  if (token.expiresAt < new Date()) {
    if (token.status === TokenStatus.active) {
      return "undetectedExpired";
    }
    return "expired";
  }
  if (token.status !== TokenStatus.active) {
    return "notActive";
  }
  return false;
}

export type newTokenInvalidReason = BadRequestException;

export function isNewTokenInvalid(
  token: Pick<TokenEntity, "expiresAt">,
): newTokenInvalidReason | false {
  const now = new Date();
  if (!Number.isFinite(token.expiresAt.getTime())) {
    return new BadRequestException({
      code: "TOKEN_EXPIRATION_INVALID",
      message: "Invalid expiration date.",
    });
  }
  if (token.expiresAt <= now) {
    return new BadRequestException({
      code: "TOKEN_EXPIRATION_IN_PAST",
      message: "The expiration date must be in the future.",
    });
  }
  const maxDate = new Date(now);
  maxDate.setFullYear(maxDate.getFullYear() + 1);
  if (token.expiresAt > maxDate) {
    return new BadRequestException({
      code: "TOKEN_LIFETIME_EXCEEDED",
      message: "The token validity period cannot exceed one year.",
    });
  }
  return false;
}

export function isRequestorAllowedToUpdateToken(
  hasPermission: boolean,
  token?: TokenEntity,
  requestor?: Requestor,
): boolean {
  // first check if the token exists and if the requestor is defined
  if (!token || !requestor?.id) {
    return false;
  }
  // then check token status
  if (token.status === TokenStatus.revoked) {
    return false;
  }
  // so token is active or expired

  // admins can manage any token (personal or service) from the admin panel
  if (hasPermission) {
    return true;
  }

  // bot tokens can only be managed by admins
  if (token.userImpersonate.type === UserType.bot) {
    return false;
  }

  // personal tokens
  // only the creator of the token can update it
  if (token.createdBy.id !== requestor.id) {
    return false;
  }
  return true;
}
