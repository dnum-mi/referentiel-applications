import { ApiPropertyOptional, PartialType, PickType } from "@nestjs/swagger";
import { Transform, type TransformFnParams } from "class-transformer";
import { IsOptional, IsString } from "class-validator";
import { CreateRoleTypeDto } from "./create-role-type.dto";

export class UpdateRoleTypeDto extends PartialType(
  PickType(CreateRoleTypeDto, ["label"] as const),
  { skipNullProperties: false },
) {
  @ApiPropertyOptional({ type: String, nullable: true })
  @Transform(({ value }: TransformFnParams) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsOptional()
  @IsString()
  description?: string | null;
}
