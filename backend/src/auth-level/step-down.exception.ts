import { ForbiddenException, HttpStatus } from "@nestjs/common";

export const STEP_DOWN_REASONS = [
  "impersonation",
  "personal-token",
  "admin-action",
] as const;
export type StepDownReason = (typeof STEP_DOWN_REASONS)[number];

export interface StepDownBody {
  statusCode: HttpStatus.FORBIDDEN;
  code: "STEP_DOWN_REQUIRED";
  stepDown: true;
  reason: StepDownReason;
  message: string;
}

export const STEP_DOWN_MESSAGES: Record<StepDownReason, string> = {
  impersonation:
    "Impersonation requires strong authentication (agent card or two-factor authentication).",
  "personal-token":
    "Creating a personal token requires strong authentication (agent card or two-factor authentication).",
  "admin-action":
    "This action requires strong authentication (agent card or two-factor authentication).",
};

export function stepDownBody(reason: StepDownReason): StepDownBody {
  return {
    statusCode: HttpStatus.FORBIDDEN,
    code: "STEP_DOWN_REQUIRED",
    stepDown: true,
    reason,
    message: STEP_DOWN_MESSAGES[reason],
  };
}

/**
 * Refus lié au niveau d'authentification (#1985). Toujours un 403 à payload typé, calqué sur le
 * refus `blocked` du middleware : un 401 déclencherait côté front la boucle `signinSilent` →
 * `signinRedirect`, qui reproduirait la même session au même niveau. Le front reconnaît
 * `stepDown: true` pour afficher un message dédié (et purger l'impersonation persistée).
 */
export class StepDownException extends ForbiddenException {
  constructor(public readonly reason: StepDownReason) {
    super(stepDownBody(reason));
  }
}
