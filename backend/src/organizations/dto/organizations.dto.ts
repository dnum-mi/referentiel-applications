import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger";
import { IsOptional, IsString, Matches, ValidateIf } from "class-validator";
import { BusinessDivisionDTO } from "src/business-division/dto/business-division.dto";
import { OrganizationMaiaReferenceDto } from "src/organization-maia-references/dto/organization-maia-references.dto";

export class CreateOrganizationDto {
  @ApiProperty({
    example: "Direction de la transformation numérique",
    description: "Nom de l'organisation",
    required: true,
  })
  @IsString()
  @Matches(/\S/, {
    context: { code: "nonBlank" },
    message: "Le chemin de l'organisation ne peut pas être vide",
  })
  path: string;

  @ApiProperty({
    example: "",
    description: "url de l'organisation",
    required: false,
  })
  @IsString()
  @IsOptional()
  url: string;

  @ApiProperty({
    example: "dtnum",
    description: "sigle de l'organisation",
    required: false,
  })
  @IsString()
  @IsOptional()
  sigle: string;

  @ApiProperty({
    example: "f09ed26a-8415-476a-be3b-ada479291c34",
    description: "L'identifiant de l'organisation parente",
    required: false,
  })
  @IsString()
  @IsOptional()
  parentId: string;

  @ApiPropertyOptional({
    example: "f09ed26a-8415-476a-be3b-ada479291c34",
    description:
      "L'identifiant de la direction métier associée (null pour détacher)",
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_object, value) => value !== null)
  @IsString()
  businessDivisionId?: string | null;
}

export class PatchOrganizationDto extends PartialType(CreateOrganizationDto, {
  skipNullProperties: false,
}) {}

export class OrganizationDto {
  @ApiProperty({
    example: "f09ed26a-8415-476a-be3b-ada479291c34",
    description: "L'identifiant de l'organisation",
  })
  id: string;

  @ApiProperty({
    example: "Direction de la transformation numérique",
    description: "Nom de l'organisation",
  })
  path: string;

  @ApiProperty({
    example: "",
    description: "url de l'organisation",
    nullable: true,
  })
  url: string | null;

  @ApiProperty({
    example: "dtnum",
    description: "sigle de l'organisation",
    nullable: true,
  })
  sigle: string | null;

  @ApiProperty({
    example: "f09ed26a-8415-476a-be3b-ada479291c34",
    description: "L'identifiant de l'organisation parente",
    nullable: true,
  })
  @IsString()
  parentId: string | null;

  @ApiProperty({
    example: "f09ed26a-8415-476a-be3b-ada479291c34",
    description: "L'identifiant de la direction métier associée",
    nullable: true,
  })
  @IsString()
  @IsOptional()
  businessDivisionId: string | null;

  @ApiPropertyOptional({
    description: "Direction métier associée à l'organisation",
    type: BusinessDivisionDTO,
    nullable: true,
  })
  businessDivision?: BusinessDivisionDTO | null;

  @ApiPropertyOptional({
    description: "Références MAIA associées à l'organisation",
    type: [OrganizationMaiaReferenceDto],
  })
  maiaReferences?: OrganizationMaiaReferenceDto[];
}

/**
 * Administrateur dont le périmètre est une organisation donnée : sa suppression lui retire ce
 * périmètre (FK `ON DELETE SET NULL`), ce qui en fait un administrateur global.
 */
export class OrganizationScopedAdminDto {
  @ApiProperty({
    example: "f09ed26a-8415-476a-be3b-ada479291c34",
    description: "L'identifiant de l'utilisateur",
  })
  id: string;

  @ApiProperty({
    example: "jean.dupont@interieur.gouv.fr",
    description: "L'adresse email de l'utilisateur",
  })
  email: string;
}
