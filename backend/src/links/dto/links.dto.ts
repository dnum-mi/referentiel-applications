import { ApiProperty, PartialType } from "@nestjs/swagger";
import { ExternalRessourceType } from "@prisma/client";
import { IsEnum, IsOptional, IsString, IsUrl } from "class-validator";
import { PaginationDto } from "src/common/dto";

export class CreateLinkDto {
  @IsUrl()
  @ApiProperty({ description: "URL du lien" })
  link: string;

  @IsEnum(ExternalRessourceType)
  @ApiProperty({
    enum: ExternalRessourceType,
    description: "Type de ressource externe",
    enumName: "ExternalRessourceType",
  })
  type: ExternalRessourceType;

  @IsString()
  @IsOptional()
  @ApiProperty({
    required: false,
    description: "Description facultative du lien",
  })
  description?: string;
}

export class UpdateLinkDto extends PartialType(CreateLinkDto) {}

export class LinkDto {
  @ApiProperty({ description: "Identifiant unique du lien" })
  id: string;

  @ApiProperty({ description: "URL du lien" })
  link: string;

  @ApiProperty({
    enum: ExternalRessourceType,
    description: "Type de ressource externe",
  })
  type: ExternalRessourceType;

  @ApiProperty({ description: "Description du lien", required: false })
  description?: string;
}

export class LinkFiltersDto extends PaginationDto {}
