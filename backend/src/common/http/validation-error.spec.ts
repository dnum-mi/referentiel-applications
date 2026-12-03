import {
  ArrayMaxSize,
  ArrayMinSize,
  Length,
  validateSync,
} from "class-validator";
import { validationException } from "./validation-error";

class Input {
  @Length(2, 4)
  name: string;

  @ArrayMinSize(2)
  @ArrayMaxSize(2)
  items: string[];
}

describe("validationException", () => {
  it.each([
    {
      items: [],
      code: "arrayMinSize",
      params: { min: 2 },
      message: "items must contain at least 2 items.",
    },
    {
      items: ["a", "b", "c"],
      code: "arrayMaxSize",
      params: { max: 2 },
      message: "items must contain at most 2 items.",
    },
  ])(
    "expose les limites du texte et du tableau ($code)",
    ({ items, code, params, message }) => {
      const input = Object.assign(new Input(), { name: "x", items });
      expect(
        validationException(validateSync(input)).getResponse(),
      ).toMatchObject({
        message: ["name must contain between 2 and 4 characters.", message],
        details: [
          { path: "name", code: "isLength", params: { min: 2, max: 4 } },
          { path: "items", code, params },
        ],
      });
    },
  );

  it("retourne un message anglais pour une contrainte personnalisée inconnue", () => {
    expect(
      validationException([
        {
          property: "name",
          constraints: { customRule: "Texte du validateur" },
        },
      ]).getResponse(),
    ).toMatchObject({
      message: ["name is invalid."],
      details: [{ path: "name", code: "customRule" }],
    });
  });

  it("traite une contrainte sans métadonnées", () => {
    expect(
      validationException([
        { property: "status", constraints: { isEnum: "" } },
      ]).getResponse(),
    ).toMatchObject({
      details: [{ path: "status", code: "isEnum", params: { allowed: [] } }],
    });
  });
});
