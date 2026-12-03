import { ApiProperty, OmitType, PartialType } from "@nestjs/swagger";
import { ApplicationType, priorityRestart } from "@prisma/client";
import { Type } from "class-transformer";
import {
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
  ValidateNested,
} from "class-validator";
import { CreateApplicationStatusDto } from "src/statuses/dto/application-status.dto";

export class CreateApplicationDto {
  @ApiProperty({
    example: "Mon application",
    description: "Label de l’application",
  })
  @IsString()
  @MinLength(2, { message: "Le label doit contenir au moins 2 caractères" })
  label: string;

  @ApiProperty({
    example: "nom-court",
    description: "Nom court de l’application",
    required: false,
  })
  @IsOptional()
  @IsString()
  shortName: string;

  @ApiProperty({
    example: "http://example.com/logo.png",
    description: "URL du logo de l’application",
    required: false,
  })
  @IsOptional()
  @IsString()
  logo?: string;

  @ApiProperty({
    example: "Application de gestion des demandes",
    description: "Description de l’application",
  })
  @IsString()
  @IsNotEmpty({ message: "La description ne peut pas être vide" })
  description: string;

  @ApiProperty({
    type: [String],
    example: ["population 1", "population 2"],
    description: "Population associée à l’application",
    required: false,
  })
  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  targetPopulations?: string[];

  @ApiProperty({
    enum: priorityRestart,
    required: false,
    enumName: "ApplicationPriorityRestart",
    nullable: true,
  })
  @IsOptional()
  @IsEnum(priorityRestart)
  priorityRestart?: priorityRestart | null;

  @ApiProperty({
    type: [String],
    example: ["finances", "RH"],
    description: "Finalités de l’application",
    required: false,
  })
  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  purposes?: string[];

  @ApiProperty({
    enum: ApplicationType,
    required: false,
    enumName: "ApplicationType",
    description: "Type d’application",
    example: "business",
  })
  @IsOptional()
  @IsEnum(ApplicationType)
  type?: ApplicationType;

  @ApiProperty({
    type: [String],
    example: ["tag1", "tag2"],
    required: false,
  })
  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  tags?: string[];

  @ApiProperty({
    description: "Statut initial de l'application",
    required: false,
    example: {
      status: "under_construction",
      statusDate: "2024-01-15T10:30:00Z",
    },
    type: () => CreateApplicationStatusDto,
  })
  @ValidateNested()
  @Type(() => CreateApplicationStatusDto)
  status: CreateApplicationStatusDto;

  @ApiProperty({
    type: [String],
    description: "Identifiants des directions de métier de l'application MOA",
    required: false,
  })
  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  businessDivisionIds?: string[];
}

export class PatchApplicationDto extends PartialType(
  OmitType(CreateApplicationDto, ["status"]),
) {}
