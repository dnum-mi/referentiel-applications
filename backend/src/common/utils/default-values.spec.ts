import { translateEnum } from "./enum.utils";
import { serializeExcelList } from "./excel-list.util";
import { generateRandomPassword } from "../../utils/functions";

it("préserve une valeur inconnue d'un catalogue de traductions", () => {
  expect(translateEnum({ known: "Connu" }, "legacy")).toBe("legacy");
  expect(translateEnum({ known: "Connu" }, null)).toBe("");
});

it("sérialise une liste Excel absente comme un tableau vide", () => {
  expect(serializeExcelList()).toBe("[]");
});

it("génère un secret de 24 caractères par défaut", () => {
  expect(generateRandomPassword()).toMatch(/^[a-zA-Z0-9_]{24}$/);
});
