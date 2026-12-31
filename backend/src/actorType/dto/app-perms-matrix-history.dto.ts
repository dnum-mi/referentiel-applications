import { ApiProperty } from "@nestjs/swagger";

const auditValue = {
  oneOf: [{ type: "string", nullable: true }, { type: "boolean" }],
};

export class PermissionAuditChangeDto {
  @ApiProperty()
  field: string;

  @ApiProperty()
  label: string;

  @ApiProperty(auditValue)
  before: string | boolean | null;

  @ApiProperty(auditValue)
  after: string | boolean | null;
}

export class PermissionAuditObjectDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ type: String, nullable: true })
  code: string | null;

  @ApiProperty()
  label: string;

  @ApiProperty({ type: [PermissionAuditChangeDto] })
  changes: PermissionAuditChangeDto[];
}

const operations = [
  "roleCreated",
  "roleUpdated",
  "roleDeleted",
  "rolePermissions",
  "actorPermissions",
  "roleAssigned",
  "roleUnassigned",
  "actorsTransferred",
] as const;

export class PermissionAuditDto {
  @ApiProperty({ enum: [...operations] })
  operation: (typeof operations)[number];

  @ApiProperty({ type: [PermissionAuditObjectDto] })
  objects: PermissionAuditObjectDto[];
}

export class AppPermsMatrixHistoryDto {
  @ApiProperty({ description: "ID unique de l'entrée d'historique" })
  id: string;

  @ApiProperty({ description: "Date de la modification" })
  createdAt: Date;

  @ApiProperty({
    description:
      "Détail des changements de droits appliqués à la matrice, par type d'acteur",
  })
  description: string;

  @ApiProperty({
    type: String,
    required: false,
    nullable: true,
    description:
      "Email de la personne ayant effectué la modification. Null si l'auteur a depuis été supprimé.",
  })
  changedByEmail: string | null;

  @ApiProperty({
    type: String,
    required: false,
    description: "Administrateur à l’origine de l’impersonation",
  })
  impersonatorEmail?: string;

  @ApiProperty({ type: PermissionAuditDto, required: false })
  details?: PermissionAuditDto;
}
