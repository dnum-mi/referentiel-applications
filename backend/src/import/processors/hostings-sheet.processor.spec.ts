// Neutralise une dépendance circulaire préexistante du graphe d'import
// (base.service <-> metadatas.service) qui casse à l'évaluation sous ts-jest.
jest.mock("src/metadatas/metadatas.service", () => ({
  MetadatasService: class {},
}));

import * as ExcelJS from "exceljs";
import { sheetLabels } from "src/applications/constants/application-export.sheet-labels";
import type { CheckPermissions } from "src/common/service/check-permissions.service";
import type { HostingsService } from "src/hostings/hostings.service";
import type { PrismaService } from "src/prisma/prisma.service";
import type { Requestor } from "src/user/entities/user.entity";
import { createEmptyReport } from "../dto/import-report.dto";
import { HostingsSheetProcessor } from "./hostings-sheet.processor";

/** Les ID d'application sont des UUID en base (cf. schema) → requis par CreateHostingDto. */
const APP_UUID = "11111111-1111-4111-8111-111111111111";
const requestor = { id: "user-1" } as unknown as Requestor;

function buildSheet(
  headers: string[],
  rows: (string | number)[][],
): ExcelJS.Worksheet {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet(sheetLabels.Hostings);
  sheet.addRow(headers);
  for (const r of rows) sheet.addRow(r);
  return sheet;
}

function setup() {
  const prisma = {
    application: {
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        where.id === APP_UUID ? { id: APP_UUID } : null,
      ),
    },
    hosting: {
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        where.id === "host-1" ? { id: "host-1" } : null,
      ),
    },
    hostingOption: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: "opt-1" }),
    },
  };
  const hostingsService = {
    createHosting: jest.fn().mockResolvedValue({ id: "new-host" }),
    updateHosting: jest.fn().mockResolvedValue({ id: "host-1" }),
  };
  const checkPermissions = { can: jest.fn().mockResolvedValue(true) };
  const processor = new HostingsSheetProcessor(
    prisma as unknown as PrismaService,
    hostingsService as unknown as HostingsService,
    checkPermissions as unknown as CheckPermissions,
  );
  return { processor, prisma, hostingsService, checkPermissions };
}

const HEADERS = [
  "ID Hébergement",
  "ID Application",
  "Label d’hébergement",
  "Fournisseur d’hébergement",
  "Site",
  "Plateforme",
];

describe("HostingsSheetProcessor", () => {
  it("identifie les hébergements sans libellé et signale les lignes sans application", async () => {
    const { processor, prisma } = setup();
    prisma.hostingOption.findFirst.mockResolvedValue({
      id: "22222222-2222-4222-8222-222222222222",
    });
    const report = createEmptyReport();
    await processor.process(
      buildSheet(HEADERS, [
        ["", "", "orphelin"],
        ["", APP_UUID, "", "Hébergeur", "Paris", "Cloud"],
        ["", APP_UUID, "", "Hébergeur", "", ""],
        ["", APP_UUID, "Sans option"],
      ]),
      requestor,
      report,
    );
    expect(report.entries[0].message).toContain("ID Application");
    expect(report.entries[1].identifier).toBe("Hébergeur (Paris)");
    expect(report.entries[2].identifier).toBe("Hébergeur");
    expect(prisma.hostingOption.findFirst).toHaveBeenCalledTimes(2);
  });

  it("crée un hébergement en créant l'option d'hébergement absente", async () => {
    const { processor, prisma, hostingsService } = setup();
    const report = createEmptyReport();
    await processor.process(
      buildSheet(HEADERS, [
        ["", APP_UUID, "Prod", "DTNUM", "RENNES", "PHYSIQUE"],
      ]),
      requestor,
      report,
    );

    expect(report.summary.created).toBe(1);
    expect(report.summary.errors).toBe(0);
    expect(prisma.hostingOption.create).toHaveBeenCalledTimes(1);
    expect(hostingsService.createHosting).toHaveBeenCalledWith(
      expect.objectContaining({
        applicationId: APP_UUID,
        hostingOptionId: "opt-1",
      }),
      "user-1",
    );
  });

  it("réutilise une option d'hébergement existante (pas de création)", async () => {
    const { processor, prisma } = setup();
    prisma.hostingOption.findFirst.mockResolvedValue({ id: "opt-existing" });
    const report = createEmptyReport();
    await processor.process(
      buildSheet(HEADERS, [
        ["", APP_UUID, "Prod", "DTNUM", "RENNES", "PHYSIQUE"],
      ]),
      requestor,
      report,
    );

    expect(report.summary.created).toBe(1);
    expect(prisma.hostingOption.create).not.toHaveBeenCalled();
  });

  it("met à jour un hébergement existant", async () => {
    const { processor, hostingsService } = setup();
    const report = createEmptyReport();
    await processor.process(
      buildSheet(HEADERS, [
        ["host-1", APP_UUID, "Prod", "DTNUM", "RENNES", "PHYSIQUE"],
      ]),
      requestor,
      report,
    );

    expect(report.summary.updated).toBe(1);
    expect(hostingsService.updateHosting).toHaveBeenCalledWith(
      "host-1",
      APP_UUID,
      expect.objectContaining({ applicationId: APP_UUID }),
      "user-1",
    );
  });

  it("consigne une erreur quand l'application est introuvable", async () => {
    const { processor } = setup();
    const report = createEmptyReport();
    await processor.process(
      buildSheet(HEADERS, [
        ["", "ghost", "Prod", "DTNUM", "RENNES", "PHYSIQUE"],
      ]),
      requestor,
      report,
    );

    expect(report.summary.errors).toBe(1);
    expect(report.entries[0].message).toMatch(/Application introuvable/i);
  });

  it("consigne une erreur quand l'hébergement à mettre à jour est introuvable", async () => {
    const { processor } = setup();
    const report = createEmptyReport();
    await processor.process(
      buildSheet(HEADERS, [
        ["ghost-host", APP_UUID, "Prod", "DTNUM", "RENNES", "PHYSIQUE"],
      ]),
      requestor,
      report,
    );

    expect(report.summary.errors).toBe(1);
    expect(report.entries[0].message).toMatch(/Hébergement introuvable/i);
  });

  it("ne traite pas l'onglet sans la colonne ID Hébergement", async () => {
    const { processor } = setup();
    const report = createEmptyReport();
    await processor.process(
      buildSheet(
        ["ID Application", "Fournisseur d’hébergement"],
        [[APP_UUID, "DTNUM"]],
      ),
      requestor,
      report,
    );

    expect(report.summary.processedSheets).not.toContain(sheetLabels.Hostings);
    expect(report.logs.join(" ")).toMatch(/colonnes manquantes/i);
  });

  it("refuse la ligne et consigne le motif sans droits HostingWrite sur l'application", async () => {
    const { processor, checkPermissions, hostingsService } = setup();
    checkPermissions.can.mockResolvedValue(false);
    const report = createEmptyReport();
    await processor.process(
      buildSheet(HEADERS, [
        ["", APP_UUID, "Prod", "DTNUM", "RENNES", "PHYSIQUE"],
      ]),
      requestor,
      report,
    );

    expect(report.summary.errors).toBe(1);
    expect(report.entries[0].message).toMatch(
      /Droits insuffisants.*Modifier les hébergements/i,
    );
    expect(hostingsService.createHosting).not.toHaveBeenCalled();
  });
});

it("ignore les lignes vides et conserve l'option d'un hébergement en mise à jour partielle", async () => {
  const { processor, hostingsService } = setup();
  const report = createEmptyReport();
  await processor.process(
    buildSheet(HEADERS, [
      ["", "", "", "", "", ""],
      ["host-1", APP_UUID, ""],
    ]),
    requestor,
    report,
  );
  expect(report.summary.updated).toBe(1);
  expect(hostingsService.updateHosting).toHaveBeenCalledWith(
    "host-1",
    APP_UUID,
    expect.not.objectContaining({ hostingOptionId: expect.anything() }),
    requestor.id,
  );
});
it("signale les lignes partielles avec un identifiant adapté et les rejets primitifs", async () => {
  const { processor, hostingsService } = setup();
  hostingsService.updateHosting.mockRejectedValue("service indisponible");
  const report = createEmptyReport();
  await processor.process(
    buildSheet(HEADERS, [
      ["host-1", APP_UUID, ""],
      ["", "", "", "Fournisseur"],
      ["", "", "", "", "Paris"],
      ["", APP_UUID, ""],
    ]),
    requestor,
    report,
  );
  expect(report.entries.map((entry) => entry.identifier)).toEqual([
    "host-1",
    "Fournisseur",
    "Paris",
    undefined,
  ]);
  expect(report.entries[0].message).toBe("service indisponible");
});

it("enregistre aussi le bâtiment et la salle de l'option créée", async () => {
  const { processor, prisma } = setup();
  const report = createEmptyReport();
  await processor.process(
    buildSheet(
      [...HEADERS, "Bâtiment", "Salle"],
      [["", APP_UUID, "Hébergement", "Interne", "Paris", "Cloud", "A", "12"]],
    ),
    requestor,
    report,
  );
  expect(report.summary.created).toBe(1);
  expect(prisma.hostingOption.create).toHaveBeenCalledWith({
    data: {
      provider: "Interne",
      site: "Paris",
      platform: "Cloud",
      building: "A",
      room: "12",
    },
    select: { id: true },
  });
});
