import { AuthLevelDto } from "src/auth-level/auth-level.dto";
import {
  STEP_DOWN_REASONS,
  StepDownReason,
} from "src/auth-level/step-down.exception";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class ValidationDetailDto {
  @ApiProperty({
    example: "targets.0.docId",
    description: "Chemin du champ dans la requête.",
  })
  path: string;
  @ApiProperty({
    example: "maxLength",
    description: "Règle de validation enfreinte.",
  })
  code: string;
  @ApiPropertyOptional({
    type: "object",
    additionalProperties: true,
    example: { max: 100 },
  })
  params?: Record<string, unknown>;
}

/**
 * Enveloppe d'erreur produite par `AllExceptionsFilter` (#2292). Documentée dans le contrat pour
 * que les clients puissent s'appuyer sur `correlationId` et sur la forme de `message`, qui est un
 * tableau lorsque l'erreur vient de la validation des DTO.
 */
export class ApiErrorDto {
  @ApiProperty({
    example: "DUPLICATE_RECORD",
    description: "Code stable de la cause de l’erreur.",
  })
  code: string;
  @ApiPropertyOptional({
    type: "object",
    additionalProperties: true,
    description: "Paramètres associés au code métier.",
  })
  params?: Record<string, unknown>;
  @ApiPropertyOptional({
    type: [ValidationDetailDto],
    description: "Une entrée par contrainte de validation enfreinte.",
  })
  details?: ValidationDetailDto[];
  @ApiPropertyOptional()
  stepDown?: boolean;
  @ApiPropertyOptional()
  strongAuthRequired?: boolean;
  @ApiPropertyOptional({ type: AuthLevelDto })
  authLevel?: AuthLevelDto;
  @ApiPropertyOptional({ enum: [...STEP_DOWN_REASONS] })
  reason?: StepDownReason;
  @ApiPropertyOptional()
  blocked?: boolean;
  @ApiPropertyOptional()
  maintenance?: boolean;

  @ApiProperty({ example: 409, description: "Statut HTTP de la réponse." })
  statusCode: number;

  @ApiProperty({
    example: "A record with the same values already exists.",
    description:
      "Message en anglais. Tableau de messages pour les erreurs de validation.",
    oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
  })
  message: string | string[];

  @ApiPropertyOptional({
    example: "Conflict",
    description: "Libellé court du statut.",
  })
  error?: string;

  @ApiProperty({
    example: "1d4f2c8e-0b6a-4f51-9d0e-2a7c5b3e9f10",
    description:
      "Identifiant de corrélation, également renvoyé dans l'en-tête X-Correlation-ID.",
  })
  correlationId: string;

  @ApiPropertyOptional({
    example: "2026-09-24T09:12:33.481Z",
    description: "Date ISO 8601 de l'erreur.",
  })
  timestamp?: string;

  @ApiPropertyOptional({
    example: "/api/v2/organizations/1",
    description: "Chemin de la requête à l'origine de l'erreur.",
  })
  path?: string;
}
