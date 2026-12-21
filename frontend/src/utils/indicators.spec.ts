import { getEcoIndexGrade } from "./get-ecoindex-grade";
import { getTimeQuadrant } from "./get-time-quadrant";
import { iqDistribution } from "./iq-distribution";

it.each([
  [100, "A"],
  [80, "B"],
  [70, "C"],
  [55, "D"],
  [40, "E"],
  [25, "F"],
  [10, "G"],
] as const)("attribue la note EcoIndex à la borne %i", (score, grade) => {
  expect(getEcoIndexGrade(score)).toBe(grade);
});

it.each([
  [3, 3, "Invest"],
  [3, 2, "Tolerate"],
  [2, 3, "Migrate"],
  [2, 2, "Eliminate"],
] as const)("classe la maturité technique %i et métier %i", (tech, business, quadrant) => {
  expect(getTimeQuadrant(tech, business)).toBe(quadrant);
});

it("place les IQ arrondis dans leur tranche et ignore les valeurs hors échelle", () => {
  const counts = [Number.NaN, -1, 0, 4.49, 4.5, 99.5, 100, 101].map((iq) => ({ iq, total: 1 }));
  const rows = iqDistribution(counts);
  expect(rows).toHaveLength(21);
  expect(rows[0]).toEqual({ iq: "0–4 %", total: 2 });
  expect(rows[1]).toEqual({ iq: "5–9 %", total: 1 });
  expect(rows[20]).toEqual({ iq: "100 %", total: 2 });
  expect(rows.reduce((total, row) => total + row.total, 0)).toBe(5);
});
