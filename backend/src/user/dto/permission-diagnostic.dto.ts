import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Permission, Roles, UserType } from "@prisma/client";
import { IsUUID } from "class-validator";

export class PermissionDiagnosticQueryDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  userId: string;

  @ApiProperty({ format: "uuid" })
  @IsUUID()
  applicationId: string;
}

export class DiagnosticRoleDto {
  @ApiProperty() id: string;
  @ApiProperty() code: string;
  @ApiProperty() label: string;
}

export class DiagnosticActorTypeDto {
  @ApiProperty() id: string;
  @ApiProperty({ type: String, nullable: true }) code: string | null;
  @ApiProperty() label: string;
  @ApiProperty({ type: DiagnosticRoleDto, nullable: true })
  role: DiagnosticRoleDto | null;
}

export class DiagnosticAssignmentDto {
  @ApiProperty() id: string;
  @ApiProperty({ enum: ["individual", "group"] }) kind: "individual" | "group";
  @ApiProperty({ type: String, nullable: true }) organizationPath:
    string | null;
  @ApiProperty({ type: DiagnosticActorTypeDto, nullable: true })
  actorType: DiagnosticActorTypeDto | null;
}

export class PermissionSourceDto {
  @ApiProperty({
    enum: [
      "global-role",
      "individual-permission",
      "role-projection",
      "actor-role",
      "legacy-actor-type",
      "default-role",
      "default-actor-type",
    ],
  })
  kind:
    | "global-role"
    | "individual-permission"
    | "role-projection"
    | "actor-role"
    | "legacy-actor-type"
    | "default-role"
    | "default-actor-type";
  @ApiProperty() label: string;
  @ApiPropertyOptional() actorId?: string;
  @ApiPropertyOptional() actorTypeId?: string;
  @ApiPropertyOptional() roleTypeId?: string;
}

export class PermissionDecisionDto {
  @ApiProperty({ enum: Permission, enumName: "Permission" })
  permission: Permission;
  @ApiProperty() label: string;
  @ApiProperty({ enum: ["application", "global"] }) scope:
    "application" | "global";
  @ApiProperty() granted: boolean;
  @ApiProperty({ type: [PermissionSourceDto] }) sources: PermissionSourceDto[];
}

export class DiagnosticUserDto {
  @ApiProperty() id: string;
  @ApiProperty() email: string;
  @ApiProperty({ enum: Roles, enumName: "Roles" }) role: Roles;
  @ApiProperty({ enum: UserType, enumName: "UserType" }) type: UserType;
  @ApiProperty() isBlocked: boolean;
  @ApiProperty({ type: String, nullable: true }) scopeOrganizationPath:
    string | null;
}

export class DiagnosticApplicationDto {
  @ApiProperty() id: string;
  @ApiProperty() label: string;
}

export class PermissionDiagnosticDto {
  @ApiProperty({
    enum: ["account"],
    description:
      "Droits du compte enregistré, hors restrictions propres à une session ou à un jeton.",
  })
  context: "account";
  @ApiProperty({ format: "date-time" }) generatedAt: string;
  @ApiProperty({ type: DiagnosticUserDto }) user: DiagnosticUserDto;
  @ApiProperty({ type: DiagnosticApplicationDto })
  application: DiagnosticApplicationDto;
  @ApiProperty({
    description:
      "Indique si le périmètre administratif du compte permet l’accès à cette fiche, indépendamment des permissions configurées.",
  })
  applicationInScope: boolean;
  @ApiProperty({ type: [DiagnosticAssignmentDto] })
  assignments: DiagnosticAssignmentDto[];
  @ApiProperty({ type: DiagnosticActorTypeDto, nullable: true })
  defaultActorType: DiagnosticActorTypeDto | null;
  @ApiProperty({ type: [PermissionDecisionDto] })
  permissions: PermissionDecisionDto[];
}
