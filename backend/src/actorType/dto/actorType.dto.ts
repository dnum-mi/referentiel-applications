import { ApiProperty, PartialType } from "@nestjs/swagger";
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from "class-validator";

class ActorTypeFieldsDto {
  @ApiProperty({
    example: "MOA",
    description: "Code du type d'acteur",
    required: true,
  })
  @IsString()
  @IsOptional()
  code: string;

  @ApiProperty({
    example: "Maîtrise d’Ouvrage",
    description: "Libellé du type d'acteur",
    required: true,
  })
  @IsString()
  label: string;

  @ApiProperty({
    example:
      "La MOA définit les besoins du projet, supervise sa mise en œuvre et veille à ce que les objectifs métiers soient atteints.",
    description: "description du type d'acteur",
    required: false,
  })
  @IsString()
  @IsOptional()
  description: string;
}

export class CreateActorTypeDto extends ActorTypeFieldsDto {
  @ApiProperty({
    description:
      "Identifiant du type de rôle dont les permissions sont héritées",
    format: "uuid",
  })
  @IsUUID()
  @IsNotEmpty()
  roleTypeId: string;
}

// La réaffectation d'un rôle utilise son propre parcours de confirmation (#3480).
export class PatchActorTypeDto extends PartialType(ActorTypeFieldsDto) {}
export class ActorTypeDto extends ActorTypeFieldsDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      "Rôle associé ; null pour les types historiques non encore migrés",
  })
  roleTypeId: string | null;

  @ApiProperty({
    example: "12345678-1234-1234-1234-123456789012",
    description: "Identifiant unique du type d'acteur",
    required: true,
  })
  @IsString()
  id: string;

  @ApiProperty({
    example: false,
    description:
      "Type d'acteur système représentant les droits par défaut d'un utilisateur non-acteur. Non assignable à un acteur réel : à exclure des sélecteurs de création/édition d'acteur.",
  })
  @IsBoolean()
  isDefault: boolean;
}
