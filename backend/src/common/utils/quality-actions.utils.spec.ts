import {
  getCompletedQualityActionKeys,
  getQualityActionLabel,
} from "./quality-actions.utils";

it("associe les actions terminées aux champs renseignés du bilan", () => {
  const keys = getCompletedQualityActionKeys({
    hasDescription: true,
    hasHosting: false,
    hasSnapvisu: true,
    actors: { MOA: true, MOE: false, TMA: true, HEB: false, REP: true },
    compliances: {
      DIMA: false,
      PDMA: true,
      HOMOLOGATION: true,
      RGAA: false,
      DSFR: null,
      RGPD: null,
    },
  });
  expect(keys).toEqual([
    "description",
    "moa",
    "tma",
    "rep",
    "pdma",
    "homologation",
    "snapvisu",
  ]);
  expect(getQualityActionLabel("moa")).toBe("Acteur MOA renseigné");
  expect(getQualityActionLabel("action-future")).toBe("action-future");
});
