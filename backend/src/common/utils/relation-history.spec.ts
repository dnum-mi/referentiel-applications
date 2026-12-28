import { scopedHistoryText } from "./relation-history";

describe("Historique des relations d’un administrateur de périmètre", () => {
  it.each(["Création", "Modification", "Suppression"])(
    "masque la fiche liée pour %s",
    (action) => {
      expect(
        scopedHistoryText(`${action} de la relation avec B\nAncienne valeur`),
      ).toBe(`${action} de la relation`);
    },
  );

  it("conserve les autres descriptions, même absentes", () => {
    expect(scopedHistoryText("Modification de la fiche")).toBe(
      "Modification de la fiche",
    );
    expect(scopedHistoryText(null)).toBeNull();
  });
});
