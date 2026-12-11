import { ApiProperty, PickType } from "@nestjs/swagger";
import {
  RolePermissionsDto,
  RoleTypeSummaryDto,
} from "src/roleType/dto/role-type.dto";

export class InheritedRoleDto extends PickType(RoleTypeSummaryDto, [
  "id",
  "code",
  "label",
]) {}

export class InheritedPermissionsDto {
  @ApiProperty({ type: InheritedRoleDto, nullable: true })
  role: InheritedRoleDto | null;

  @ApiProperty({ type: RolePermissionsDto })
  permissions: RolePermissionsDto;

  @ApiProperty({ enum: ["role", "legacy"] })
  source: "role" | "legacy";
}
