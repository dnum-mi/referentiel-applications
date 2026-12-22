import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Permission, Roles } from "@prisma/client";
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
} from "class-validator";
import { AuthLevelDto } from "src/auth-level/auth-level.dto";
import { DELEGATED_AUTH } from "src/permissions/delegated-auth";
import type { DelegatedAuth } from "src/permissions/delegated-auth";
import { IMPERSONATION_AUTH } from "src/permissions/impersonation-auth";
import type { ImpersonationAuth } from "src/permissions/impersonation-auth";
import { TOKEN_ACCOUNT_ROLE } from "src/token/domain/token.entity";
import { OrganizationDto } from "src/organizations/dto/organizations.dto";

export class UserFollowedApplicationDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  label: string;
}

export const UserType = {
  human: "human",
  bot: "bot",
} as const;

export class UserEntity {
  @ApiProperty()
  @IsString()
  id: string;

  @ApiProperty()
  @IsString()
  email: string;

  @ApiProperty({
    required: true,
    enum: Roles,
    enumName: "Roles",
    description: "Rôle attribué à un utilisateur",
  })
  @IsEnum(Roles)
  role: Roles;

  @IsString()
  @IsOptional()
  organizationId: string | null;

  @ApiProperty({ type: () => OrganizationDto, required: false })
  @IsOptional()
  organization?: OrganizationDto | null;

  @IsString()
  @IsOptional()
  scopeOrganizationId: string | null;

  @ApiProperty({ type: () => OrganizationDto, required: false })
  @IsOptional()
  scopeOrganization?: OrganizationDto | null;

  @ApiProperty({ enum: UserType, enumName: "UserType" })
  @IsString()
  @IsEnum(UserType)
  type: keyof typeof UserType;

  @ApiProperty({
    description: "Préférence de notification par email",
    required: false,
    default: true,
  })
  @IsBoolean()
  @IsOptional()
  emailNotificationsEnabled?: boolean;

  @ApiProperty({
    description:
      "Identifiants des documents Grist synchronisés depuis la recherche",
    required: false,
    isArray: true,
    type: String,
  })
  @IsOptional()
  @IsString({ each: true })
  gristDocIds?: string[];

  @ApiProperty({
    description: "Instance Grist des documents synchronisés",
    required: false,
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsString()
  gristUrl?: string | null;

  @ApiProperty({
    description:
      "Une clé d'API Grist est enregistrée (la clé elle-même n'est jamais renvoyée)",
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  hasGristApiKey?: boolean;

  @ApiProperty({
    description: "Applications suivies par l'utilisateur",
    required: false,
    type: () => [UserFollowedApplicationDto],
  })
  @IsOptional()
  followedApplications?: UserFollowedApplicationDto[];

  @ApiProperty({
    required: true,
    enum: Permission,
    enumName: "Permission",
    isArray: true,
    description:
      "Liste des permissions supplémentaires accordées à un utilisateur",
  })
  additionalPermissions: (keyof typeof Permission)[];

  @ApiProperty({
    required: false,
    nullable: true,
    description:
      "Date de la dernière modification des droits (rôle/permissions) de cet utilisateur",
  })
  @IsOptional()
  lastPermissionChangeAt?: Date | null;

  @ApiProperty({
    required: false,
    nullable: true,
    description:
      "Email de l'auteur de la dernière modification des droits. Null si jamais modifié ou si l'auteur a depuis été supprimé.",
  })
  @IsOptional()
  @IsString()
  lastPermissionChangedByEmail?: string | null;

  @ApiProperty({
    required: false,
    nullable: true,
    description:
      "Email de l'administrateur réel si la dernière modification des droits a été faite sous impersonation (#2061).",
  })
  @IsOptional()
  @IsString()
  lastPermissionChangedByImpersonatorEmail?: string | null;

  @ApiProperty({
    description:
      "Si l'accès de l'utilisateur est bloqué. Un utilisateur bloqué est rejeté à l'authentification.",
    default: false,
  })
  @IsBoolean()
  isBlocked: boolean;

  @ApiProperty({
    required: false,
    nullable: true,
    description: "Date à laquelle l'utilisateur a été bloqué",
  })
  @IsOptional()
  blockedAt?: Date | null;
}

export class UserWithPermissions extends UserEntity {
  @ApiProperty({
    required: false,
    enum: Permission,
    enumName: "Permission",
    isArray: true,
    description: "Liste des permissions liées au rôle d'un utilisateur",
  })
  @IsOptional()
  permissions?: (keyof typeof Permission)[];

  /**
   * Niveau d'authentification de la session (#1985). Posé par `AuthMiddleware` sur le
   * Requestor de la requête, jamais lu en base : tout code qui reconstruit un utilisateur
   * depuis Prisma (cible d'impersonation, jeton API, `GET /users`) ne le porte pas — et c'est
   * voulu, ces branches sont refusées ou exemptes. Corollaire : toute réponse qui décrit
   * l'utilisateur COURANT doit dériver du Requestor, pas d'une relecture Prisma.
   */
  @ApiPropertyOptional({
    type: () => AuthLevelDto,
    description:
      "Niveau d'authentification de la session courante (absent en mode off et pour les jetons API)",
  })
  @IsOptional()
  authLevel?: AuthLevelDto;
}

export class Requestor extends UserWithPermissions {
  /** Contexte vérifié par le middleware, jamais fourni par le client ni exposé en JSON. */
  [DELEGATED_AUTH]?: DelegatedAuth;
  [IMPERSONATION_AUTH]?: ImpersonationAuth;
  [TOKEN_ACCOUNT_ROLE]?: Roles;

  @IsArray()
  @IsOptional()
  groups?: string[];
}

export class UserWithPermissionsAndFullNameMaia extends UserWithPermissions {
  @IsString()
  @IsOptional()
  fullName: string;

  @IsString()
  @IsOptional()
  lastName: string;

  @IsString()
  @IsOptional()
  firstName: string;
}
