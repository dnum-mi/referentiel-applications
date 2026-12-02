import {
  getFullField,
  mapHostings,
  mapCompliances,
  mapApplications,
  mapLabels,
  mapReports,
  mapRelationsIn,
  mapRelationsOut,
  mapTechnologies,
} from "./application-export.map";
import type { ApplicationWithAllRelations } from "src/applications/types/application.type";

/**
 * L'export Excel des relations (#2287).
 *
 * Décision prise pour la corrélation : elle est exportée comme les autres
 * relations. Une corrélation n'existe qu'après acceptation explicite par un
 * administrateur ; elle est alors visible sur les deux fiches, et l'export
 * doit refléter ce que l'utilisateur voit. Le libellé « Est corrélée à »,
 * identique dans les deux sens, la distingue sans ambiguïté d'une dépendance
 * fonctionnelle. Ce test fige ce choix : le mapping étant générique, rien ne
 * signalerait une exclusion accidentelle.
 */
describe("export des relations", () => {
  const app = {
    id: "app-a",
    label: "Application A",
    relationsAsSource: [
      {
        type: "is_correlated_with",
        targetApplication: { id: "app-b", label: "Application B" },
      },
      {
        type: "is_part_of",
        targetApplication: { id: "app-c", label: "Application C" },
      },
    ],
    relationsAsTarget: [
      {
        type: "is_correlated_with",
        sourceApplication: { id: "app-z", label: "Application Z" },
      },
    ],
  } as unknown as ApplicationWithAllRelations;

  it("exporte la corrélation avec son libellé, au même titre que les autres relations", () => {
    const rows = mapRelationsOut(app);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      sourceId: "app-a",
      targetId: "app-b",
      type: "Est corrélée à",
    });
  });

  it("garde le même libellé vu depuis l'application cible", () => {
    // La relation est symétrique : contrairement aux autres types, le libellé
    // ne s'inverse pas selon le sens de lecture.
    const [row] = mapRelationsIn(app);

    expect(row).toMatchObject({
      sourceId: "app-z",
      targetId: "app-a",
      type: "Est corrélée à",
    });
  });

  it("conserve les libellés orientés des autres types", () => {
    const [, partOf] = mapRelationsOut(app);

    expect(partOf.type).toBe("Fait partie de");
  });
});

describe("export des technologies", () => {
  it("traduit les trois statuts partitionnants et la source manuelle à date fixe", () => {
    const now = new Date("2026-01-15T12:00:00Z");
    const app = {
      id: "app-tech",
      label: "Application technique",
      technologies: [
        { eolDate: new Date("2025-01-01"), eoasDate: new Date("2024-01-01") },
        { eolDate: new Date("2026-02-01"), eoasDate: new Date("2024-01-01") },
        { eolDate: new Date("2030-01-01"), eoasDate: new Date("2024-01-01") },
        { eolDate: null, eoasDate: null },
      ].map((dates) => ({
        technology: "Runtime",
        product: "Produit",
        version: null,
        latestVersion: null,
        eolSource: "manual" as const,
        ...dates,
      })),
    };
    const rows = mapTechnologies(app, now);

    expect(rows.map((row) => row["technologies.status"])).toEqual([
      "Fin de vie dépassée",
      "Fin de vie proche",
      "Fin de support actif dépassée",
      "Sans alerte de fin de vie",
    ]);
    expect(rows[0]).toMatchObject({
      applicationId: "app-tech",
      applicationLabel: "Application technique",
      "technologies.eolDate": "2025-01-01",
      "technologies.eoasDate": "2024-01-01",
      "technologies.eolSource": "Saisie manuelle",
      "technologies.version": "",
      "technologies.latestVersion": "",
    });
    expect(rows[3]["technologies.eolDate"]).toBe("");
  });

  it("ne crée aucune ligne pour une application sans technologie", () => {
    expect(
      mapTechnologies({ id: "app", label: "Application", technologies: [] }),
    ).toEqual([]);
  });
});

it("exporte les champs imbriqués, les hébergeurs, les libellés et les signalements", () => {
  const app = {
    id: "a",
    label: "A",
    currentStatus: { status: "deleted" },
    hostings: [
      { hostingOption: { provider: "Interne", site: "Paris" } },
      { hostingOption: { provider: "Prestataire" } },
    ],
    labels: [{ value: "Alias", labelSource: { source: "MAIA" } }],
    reports: [{ description: "Coquille", status: "done" }],
  } as unknown as ApplicationWithAllRelations;
  expect(getFullField(app, "currentStatus.status")).toBe("deleted");
  expect(getFullField(app, "absent")).toBe("");
  expect(getFullField(app, "currentStatus")).toBe(
    JSON.stringify(app.currentStatus),
  );
  expect(getFullField(app, "hostings")).toBe("Interne (Paris), Prestataire");
  expect(mapLabels(app)).toEqual([
    {
      applicationId: "a",
      applicationLabel: "A",
      "labels.value": "Alias",
      "labels.labelSource.source": "MAIA",
    },
  ]);
  expect(mapReports(app)).toEqual([
    {
      applicationId: "a",
      applicationLabel: "A",
      "report.description": "Coquille",
      "report.status": "Terminée",
    },
  ]);
});

it("exporte chaque hébergement et conserve une ligne lorsque son option a été supprimée", () => {
  const app = {
    id: "app",
    label: "Portail",
    hostings: [
      {
        id: "primary",
        label: "Principal",
        hostingOption: {
          provider: "Interne",
          site: "Paris",
          platform: "Cloud",
          building: "B",
          room: "12",
        },
      },
      { id: "legacy", label: null, hostingOption: null },
    ],
  } as unknown as ApplicationWithAllRelations;

  expect(mapHostings(app)).toEqual([
    {
      applicationId: "app",
      applicationLabel: "Portail",
      "hostings.id": "primary",
      "hostings.label": "Principal",
      "hostings.provider": "Interne",
      "hostings.site": "Paris",
      "hostings.platform": "Cloud",
      "hostings.building": "B",
      "hostings.room": "12",
    },
    {
      applicationId: "app",
      applicationLabel: "Portail",
      "hostings.id": "legacy",
      "hostings.label": "",
      "hostings.provider": "",
      "hostings.site": "",
      "hostings.platform": "",
      "hostings.building": "",
      "hostings.room": "",
    },
  ]);
});

it("conserve les options absentes et les booléens de conformité dans les exports", () => {
  const app = {
    id: "a",
    label: "A",
    hostings: [{ hostingOption: null }],
    compliance: { dima_is_hno: true, dima_recovery_plan: false },
  } as unknown as ApplicationWithAllRelations;
  expect(getFullField(app, "hostings")).toBe("");
  expect(mapCompliances(app)).toEqual([
    expect.objectContaining({ dima_is_hno: "Oui", dima_recovery_plan: "Non" }),
  ]);
  expect(
    mapApplications([{ id: "a", label: "A" } as ApplicationWithAllRelations]),
  ).toEqual([
    expect.objectContaining({ tags: "", purposes: "", targetPopulations: "" }),
  ]);
});

it("préserve un alias sans source lors de l'export", () => {
  const app = {
    id: "a",
    label: "A",
    labels: [{ value: "Alias", labelSource: null }],
  } as unknown as ApplicationWithAllRelations;
  expect(mapLabels(app)[0]).toMatchObject({
    "labels.value": "Alias",
    "labels.labelSource.source": "",
  });
});
