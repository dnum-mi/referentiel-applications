import { ApiProperty, OmitType, PartialType } from "@nestjs/swagger";
import { AppPermsDto } from "src/actorType/dto/app-perms-matrix.dto";

export class RolePermissionsDto extends OmitType(AppPermsDto, [
  "actorTypeId",
]) {}
export class UpdateRolePermissionsDto extends PartialType(RolePermissionsDto, {
  skipNullProperties: false,
}) {}

export class RoleTypeActorTypeDto {
  @ApiProperty({
    example: "12345678-1234-1234-1234-123456789012",
    description: "Identifiant unique du type d'acteur associé",
  })
  id: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: "RSI",
    description: "Code court du type d'acteur associé",
  })
  code: string | null;

  @ApiProperty({
    example: "Responsable de la Sécurité des SI",
    description: "Libellé du type d'acteur associé",
  })
  label: string;

  @ApiProperty({
    example: false,
    description:
      "Indique s'il s'agit du type d'acteur système représentant les droits par défaut d'un non-acteur",
  })
  isDefault: boolean;
}

export class RoleTypeSummaryDto {
  @ApiProperty({
    example: "12345678-1234-1234-1234-123456789012",
    description: "Identifiant unique du type de rôle",
  })
  id: string;

  @ApiProperty({
    example: "SSI",
    description: "Code fonctionnel unique du type de rôle",
  })
  code: string;

  @ApiProperty({
    example: "Sécurité des SI",
    description: "Libellé d'affichage du type de rôle",
  })
  label: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: "Habilitations partagées entre les acteurs de la filière SSI.",
    description: "Description fonctionnelle du type de rôle",
  })
  description: string | null;

  @ApiProperty({
    example: false,
    description:
      "Indique s'il s'agit d'un type de rôle système nécessaire au fonctionnement du référentiel",
  })
  isSystem: boolean;

  @ApiProperty({
    example: 2,
    description: "Nombre de types d'acteurs rattachés à ce type de rôle",
  })
  actorTypesCount: number;
}

export class RoleTypeDetailDto extends RoleTypeSummaryDto {
  @ApiProperty({
    type: RolePermissionsDto,
    description:
      "Matrice des permissions applicatives portée par ce type de rôle",
  })
  permissions: RolePermissionsDto;

  @ApiProperty({
    type: RoleTypeActorTypeDto,
    isArray: true,
    description: "Types d'acteurs rattachés à ce type de rôle",
  })
  actorTypes: RoleTypeActorTypeDto[];
}
