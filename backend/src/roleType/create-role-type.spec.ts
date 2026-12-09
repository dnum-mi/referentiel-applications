import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { AppPermissionsValues } from "src/common/utils/types";
import { CreateRoleTypeDto } from "./dto/create-role-type.dto";
import { initialRolePermissions } from "./initial-role-permissions";

describe("Création d'un type de rôle", () => {
  it.each(["code", "label"])(
    "exige un texte non vide pour %s",
    async (field) => {
      for (const value of [undefined, null, "", "   ", 42]) {
        const dto = plainToInstance(CreateRoleTypeDto, {
          code: "SSI",
          label: "Sécurité",
          [field]: value,
        });
        expect((await validate(dto)).map((error) => error.property)).toEqual([
          field,
        ]);
      }
    },
  );

  it("accepte un rôle sans description et normalise le code et le libellé", async () => {
    const dto = plainToInstance(CreateRoleTypeDto, {
      code: " SSI ",
      label: " Sécurité ",
    });
    expect(await validate(dto)).toEqual([]);
    expect(dto).toMatchObject({ code: "SSI", label: "Sécurité" });
  });

  it("rejette un code de plus de 50 caractères ou un libellé de plus de 255 caractères", async () => {
    const dto = plainToInstance(CreateRoleTypeDto, {
      code: "A".repeat(51),
      label: "B".repeat(256),
    });
    expect((await validate(dto)).map((error) => error.property)).toEqual([
      "code",
      "label",
    ]);
  });

  it("désactive chaque permission applicative", () => {
    expect(Object.keys(initialRolePermissions).sort()).toEqual(
      [...AppPermissionsValues].sort(),
    );
    expect(
      Object.values(initialRolePermissions).every((value) => value === false),
    ).toBe(true);
  });
});
