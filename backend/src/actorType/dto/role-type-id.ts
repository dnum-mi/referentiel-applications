import { applyDecorators } from "@nestjs/common";
import { ApiProperty } from "@nestjs/swagger";
import { isUUID, ValidateBy } from "class-validator";

// La reprise #3484 préfixe l'identifiant historique du type d'acteur (colonne texte).
const migratedRoleId = /^legacy-3484-[A-Za-z0-9_-]+$/;

export function RoleTypeId() {
  return applyDecorators(
    ApiProperty({
      description: "Identifiant du rôle existant, créé ou issu de la migration",
      oneOf: [
        { type: "string", format: "uuid" },
        { type: "string", pattern: migratedRoleId.source },
      ],
    }),
    ValidateBy({
      name: "isRoleTypeId",
      validator: {
        validate: (value: unknown) =>
          typeof value === "string" &&
          (isUUID(value) || migratedRoleId.test(value)),
      },
    }),
  );
}
