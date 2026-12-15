import { regexTag, regexPriority, regexLink, regexFormatTag } from "./regex";
import { generateId } from "./generator-utils";
import { isEmailValid } from "./email";

it.each(["contact@example.org", "  prenom.nom+service@sous-domaine.example.fr  "])("accepte une adresse usuelle %s", (value) => {
  expect(isEmailValid(value)).toBe(true);
});

it.each(["", "sans-domaine@", "contact@exemple", "contact@example.", "nom utilisateur@example.fr", "contact@autre@example.fr"])(
  "refuse une adresse incomplète ou ambiguë %s",
  (value) => {
    expect(isEmailValid(value)).toBe(false);
  },
);

it("reconnaît les tags, la priorité et les libellés de filtres", () => {
  const search = "Tag:Messagerie priorité:haute tag:Web2";
  expect(Array.from(search.matchAll(regexTag), (match) => match[1])).toEqual(["Messagerie", "Web2"]);
  expect(regexPriority.exec(search)?.[1]).toBe("haute");
  expect(regexFormatTag.test("service-web-2")).toBe(true);
  expect(regexFormatTag.test("deux mots")).toBe(false);
});
it("reconnaît les liens entiers avec leur port et chemin", () => {
  expect(regexLink.exec("https://portail.example.org:8080/a")?.slice(1)).toEqual(["portail.example.org", ":8080", "/a"]);
  expect(regexLink.test("consulter www.example.org")).toBe(false);
});
it("ajoute préfixe et suffixe à l'identifiant uniquement lorsqu'ils sont fournis", () => {
  expect(generateId("app", "label")).toMatch(/^app-[a-z0-9]+-label$/);
  expect(generateId()).toMatch(/^[a-z0-9]+$/);
});
