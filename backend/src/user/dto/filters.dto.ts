import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsArray, IsEnum, IsOptional, IsString } from "class-validator";
import { PaginationDto } from "../../common/dto";
import { UserType } from "../entities/user.entity";

export class UserFilterDto extends PaginationDto {
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    description: "Type d'utilisateur. Utiliser les valeurs de /userTypes",
    enum: UserType,
    isArray: true,
    example: ["human"],
  })
  @IsOptional()
  @IsArray()
  @IsEnum(UserType, { each: true })
  // Le client web transmet type=human,bot et les clients OpenAPI peuvent répéter type.
  @Transform(({ value }) =>
    (Array.isArray(value) ? value : [value]).flatMap((type: unknown) =>
      typeof type === "string" ? type.split(",") : [type],
    ),
  )
  type: (keyof typeof UserType)[] = [UserType.human];
}
