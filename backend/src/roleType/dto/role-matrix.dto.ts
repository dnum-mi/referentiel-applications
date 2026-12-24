import { ApiProperty } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsHash,
  IsNotEmptyObject,
  IsObject,
  ValidateNested,
} from "class-validator";
import { RoleTypeId } from "src/actorType/dto/role-type-id";
import { RoleTypeDetailDto, UpdateRolePermissionsDto } from "./role-type.dto";

export class RoleMatrixRowDto extends RoleTypeDetailDto {
  @ApiProperty({
    description: "Empreinte des droits et des types d’acteurs affichés",
  })
  revision: string;
}

export class RoleMatrixChangeDto {
  @RoleTypeId()
  roleTypeId: string;

  @ApiProperty()
  @IsHash("sha256")
  revision: string;

  @ApiProperty({ type: UpdateRolePermissionsDto })
  @IsNotEmptyObject()
  @ValidateNested()
  @Type(() => UpdateRolePermissionsDto)
  permissions: UpdateRolePermissionsDto;
}

export class UpdateRoleMatrixDto {
  @ApiProperty({ type: [RoleMatrixChangeDto] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique((item: RoleMatrixChangeDto) => item?.roleTypeId)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => RoleMatrixChangeDto)
  changes: RoleMatrixChangeDto[];
}
