import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, type TransformFnParams } from "class-transformer";
import { IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";

function trimText({ value }: TransformFnParams) {
  return typeof value === "string" ? value.trim() : value;
}

export class CreateRoleTypeDto {
  @ApiProperty({ example: "SSI", maxLength: 50 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  code: string;

  @ApiProperty({ example: "Sécurité des SI", maxLength: 255 })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  label: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;
}
