import { ApiProperty } from "@nestjs/swagger";
import { IsHash, IsUUID } from "class-validator";

export class PreviewRoleDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  roleTypeId: string;
}

export class ConfirmRoleDto extends PreviewRoleDto {
  @ApiProperty({ description: "Empreinte de la prévisualisation confirmée" })
  @IsHash("sha256")
  revision: string;
}

export class AffectedApplicationDto {
  @ApiProperty()
  id: string;
  @ApiProperty()
  label: string;
  @ApiProperty()
  assignments: number;
}

export class RoleReassignmentPreviewDto {
  @ApiProperty()
  currentRole: string;
  @ApiProperty()
  nextRole: string;
  @ApiProperty({ type: [String] })
  gains: string[];
  @ApiProperty({ type: [String] })
  losses: string[];
  @ApiProperty({ type: [AffectedApplicationDto] })
  applications: AffectedApplicationDto[];
  @ApiProperty()
  revision: string;
}
