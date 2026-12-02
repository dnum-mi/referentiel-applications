import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { MetadataAction } from "@prisma/client";
import { IsDateString, IsOptional } from "class-validator";
import { PaginationDto } from "src/common/dto";
import { UserEntity } from "src/user/entities/user.entity";

export class MetadataFiltersDto extends PaginationDto {
  @ApiPropertyOptional({
    description: "Date de création minimale (inclusive)",
    example: "2023-01-01T00:00:00.000Z",
    type: String,
  })
  @IsOptional()
  @IsDateString()
  createdAtGte?: string;

  @ApiPropertyOptional({
    description: "Date de création maximale (inclusive)",
    example: "2023-12-31T23:59:59.999Z",
    type: String,
  })
  @IsOptional()
  @IsDateString()
  createdAtLte?: string;
}

export class ApplicationLightDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  label: string;
}

export class MetadataDto {
  @ApiProperty({
    description: "ID de la métadonnée",
    example: "5708d232-8338-4abf-8f38-8370acc89497",
  })
  id: string;

  @ApiProperty({
    description: "ID de l'application liée",
    example: "5708d232-8338-4abf-8f38-8370acc89497",
    nullable: true,
  })
  applicationId: string | null;

  @ApiProperty({
    description: "Action effectuée sur la métadonnée",
    example: MetadataAction.add,
    enum: MetadataAction,
    enumName: "MetadataAction",
  })
  action: MetadataAction;

  @ApiProperty({
    description: "ID de l'acteur lié à la métadonnée",
    example: "5708d232-8338-4abf-8f38-8370acc89497",
    nullable: true,
  })
  actorId: string | null;

  @ApiProperty({
    description: "Date de création de la métadonnée",
    example: "2023-10-01T12:00:00Z",
    type: String,
  })
  createdAt: Date;

  @ApiProperty({
    description: "ID de la conformité liée à la métadonnée",
    example: "5708d232-8338-4abf-8f38-8370acc89497",
    nullable: true,
  })
  complianceId: string | null;

  @ApiProperty({
    description: "ID de l'utilisateur qui a créé la métadonnée",
    example: "5708d232-8338-4abf-8f38-8370acc89497",
  })
  createdById: string;

  @ApiProperty({
    description: "ID du propriétaire des données lié à la métadonnée",
    example: "5708d232-8338-4abf-8f38-8370acc89497",
    nullable: true,
  })
  dataOwnerId: string | null;

  @ApiProperty({
    description: "Description de la métadonnée",
    example: "Métadonnée initiale",
    nullable: true,
  })
  description: string | null;

  @ApiProperty({
    description: "ID de la ressource externe liée à la métadonnée",
    example: "5708d232-8338-4abf-8f38-8370acc89497",
    nullable: true,
  })
  externalRessourceId: string | null;

  @ApiProperty({
    description: "ID de l'hébergement lié à la métadonnée",
    example: "5708d232-8338-4abf-8f38-8370acc89497",
    nullable: true,
  })
  hostingId: string | null;

  @ApiProperty({
    description: "ID du label lié à la métadonnée",
    example: "5708d232-8338-4abf-8f38-8370acc89497",
    nullable: true,
  })
  labelId: string | null;

  @ApiProperty({ required: false, type: () => ApplicationLightDto })
  application?: ApplicationLightDto;

  @ApiProperty({
    description: "Utilisateur qui a créé la métadonnée",
    type: UserEntity,
  })
  createdBy: UserEntity;

  @ApiProperty({
    description:
      "ID de l'administrateur réel si la métadonnée a été créée sous impersonation",
    example: "5708d232-8338-4abf-8f38-8370acc89497",
    nullable: true,
    required: false,
  })
  impersonatorId?: string | null;

  @ApiProperty({
    description:
      "Administrateur réel si la métadonnée a été créée sous impersonation",
    type: UserEntity,
    nullable: true,
    required: false,
  })
  impersonator?: UserEntity | null;
}

export class FirstLastMetadataDto {
  @ApiProperty({
    description: "La première métadonnée de l'application",
    type: MetadataDto,
    nullable: true,
  })
  first: MetadataDto | null;

  @ApiProperty({
    description: "La dernière métadonnée de l'application",
    type: MetadataDto,
    nullable: true,
  })
  last: MetadataDto | null;
}
