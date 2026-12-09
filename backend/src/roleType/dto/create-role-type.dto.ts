import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, type TransformFnParams } from "class-transformer";
import { IsNotEmpty, IsOptional, IsString } from "class-validator";

function trimText({ value }: TransformFnParams) {
  return typeof value === "string" ? value.trim() : value;
}

export class CreateRoleTypeDto {
  @ApiProperty({ example: "SSI" })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  code: string;

  @ApiProperty({ example: "Sécurité des SI" })
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  label: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;
}
