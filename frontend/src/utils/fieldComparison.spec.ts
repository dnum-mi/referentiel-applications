import { areFieldsModified } from "./fieldComparison";

describe("Champs d'un formulaire", () => {
  it("ignore les champs non suivis et normalise les valeurs absentes", () => {
    const initial = { label: null, description: undefined, draft: true };
    const current = { label: "", description: "", draft: false };
    expect(areFieldsModified<typeof initial | typeof current>(initial, current, ["label", "description"])).toBe(false);
    expect(areFieldsModified<typeof initial | typeof current>(initial, current, ["draft"])).toBe(true);
  });

  it.each([
    { next: ["a", "b"], modified: false },
    { next: ["a"], modified: true },
    { next: ["b", "a"], modified: true },
    { next: "a,b", modified: true },
  ])("compare les sélections et leur ordre ($next)", ({ next, modified }) => {
    expect(areFieldsModified<{ tags: string[] | string }>({ tags: ["a", "b"] }, { tags: next }, ["tags"])).toBe(modified);
  });
});
