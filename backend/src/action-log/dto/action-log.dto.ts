import { ApiProperty, ApiPropertyOptional, PickType } from "@nestjs/swagger";
import { Permission, Roles } from "@prisma/client";
import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
} from "class-validator";
import { PaginationDto } from "src/common/dto";
import { UserEntity } from "src/user/entities/user.entity";

export const ACTION_LOG_METHODS = ["POST", "PATCH", "PUT", "DELETE"] as const;
export type ActionLogMethod = (typeof ACTION_LOG_METHODS)[number];

class ActionLogUserDto extends PickType(UserEntity, ["id", "email"]) {}

export class ActionLogFiltersDto extends PaginationDto {
  @ApiPropertyOptional({
    description: "Date minimale (inclusive)",
    example: "2023-01-01T00:00:00.000Z",
    type: String,
  })
  @IsOptional()
  @IsDateString()
  createdAtGte?: string;

  @ApiPropertyOptional({
    description: "Date maximale (inclusive)",
    example: "2023-12-31T23:59:59.999Z",
    type: String,
  })
  @IsOptional()
  @IsDateString()
  createdAtLte?: string;

  @ApiPropertyOptional({
    description: "Méthode HTTP mutante journalisée",
    enum: ACTION_LOG_METHODS,
    example: "PATCH",
  })
  @IsOptional()
  @IsIn(ACTION_LOG_METHODS)
  method?: ActionLogMethod;

  @ApiPropertyOptional({
    description:
      "Email exact (insensible à la casse) de l'identité effective de la requête",
    example: "agent@interieur.gouv.fr",
  })
  @IsOptional()
  @IsString()
  userEmail?: string;

  @ApiPropertyOptional({
    description:
      "Email exact (insensible à la casse) de l'administrateur réel ayant agi sous impersonation",
    example: "admin@interieur.gouv.fr",
  })
  @IsOptional()
  @IsString()
  impersonatorEmail?: string;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      "Restreindre aux seules actions exécutées sous impersonation (impersonatorId renseigné)",
    example: true,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === "true") return true;
    if (value === "false") return false;
    return value;
  })
  @IsBoolean()
  impersonatedOnly?: boolean;

  @ApiPropertyOptional({
    description:
      "Recherche libre sur le chemin de la requête ou l'email de l'identité effective / de l'administrateur réel",
  })
  @IsOptional()
  @IsString()
  search?: string;
}

export class ActionLogDto {
  @ApiProperty({ description: "ID unique de l'entrée du journal" })
  id: string;

  @ApiProperty({ description: "Date de la requête" })
  createdAt: Date;

  @ApiProperty({ description: "Méthode HTTP de la requête" })
  method: string;

  @ApiProperty({ description: "Chemin de la requête (sans query string)" })
  path: string;

  @ApiProperty({ description: "Code de statut HTTP renvoyé" })
  statusCode: number;

  @ApiPropertyOptional({
    enum: Roles,
    enumName: "Roles",
    nullable: true,
    description: "Rôle effectif lors de la consultation de Technologies",
  })
  accessRole?: Roles | null;

  @ApiPropertyOptional({
    enum: Permission,
    enumName: "Permission",
    nullable: true,
    description: "Capacité déléguée pour consulter les technologies",
  })
  accessPermission?: Permission | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      "Périmètre effectif lors de la consultation, nul pour un accès global",
  })
  accessScope?: string | null;

  @ApiProperty({
    type: ActionLogUserDto,
    description:
      "Identité effective de la requête (la cible en cas d'impersonation)",
  })
  user: ActionLogUserDto;

  @ApiProperty({
    required: false,
    nullable: true,
    description:
      "ID de l'administrateur réel si l'action a été faite sous impersonation",
  })
  impersonatorId?: string | null;

  @ApiProperty({
    type: ActionLogUserDto,
    required: false,
    nullable: true,
    description:
      "Administrateur réel si l'action a été faite sous impersonation",
  })
  impersonator?: ActionLogUserDto | null;
}
