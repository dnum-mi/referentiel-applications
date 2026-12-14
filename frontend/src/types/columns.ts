import { type Permission } from "@/client";

export type ColumnConfig = {
  field: string;
  header: string;
  sortable?: boolean;
  defaultWidth?: string;
  visible?: boolean;
} & ({ alwaysAvailable: true; requiredPermissions?: never } | { alwaysAvailable?: false; requiredPermissions: Permission[] });

function standardColumn(field: string, header: string, width: number, visible = false): ColumnConfig {
  return { field, header, sortable: true, defaultWidth: width + "px", visible, alwaysAvailable: true };
}

function restrictedColumn(field: string, header: string, width: number, visible = false): ColumnConfig {
  return { field, header, sortable: true, defaultWidth: width + "px", visible, requiredPermissions: ["ColumnRead"] };
}

export const AVAILABLE_COLUMNS: ColumnConfig[] = [
  standardColumn("quality", "IQ", 80, true),
  standardColumn("label", "Nom", 300, true),
  standardColumn("priorityRestart", "Priorité", 160, true),
  restrictedColumn("hostingDisplay", "Hébergement", 280, true),
  standardColumn("tag", "Tags", 240, true),
  restrictedColumn("moa", "MOA", 200),
  restrictedColumn("moe", "MOE", 200),
  restrictedColumn("hostingProviderDisplay", "Fournisseur", 200),
  restrictedColumn("hostingPlatformDisplay", "Plateforme", 200),
  restrictedColumn("hostingManager", "Responsable hébergement", 200),
  standardColumn("businessDivision", "Direction métier", 120),
  restrictedColumn("rsimm", "RSIMM", 200),
  restrictedColumn("dima", "DIMA", 150),
  restrictedColumn("pdma", "PDMA", 150),
  restrictedColumn("rgaa", "RGAA", 150),
  restrictedColumn("dsfr", "DSFR", 150),
  restrictedColumn("rgpd", "RGPD", 150),
  restrictedColumn("pra", "PRA", 150),
  restrictedColumn("homologation", "Homologation", 180),
  restrictedColumn("homologationDateEnd", "Date de fin d'homologation", 220),
  standardColumn("status", "Statut", 150),
  standardColumn("applicationViews", "Nombre de consultations", 100),
  standardColumn("technicalMaturity", "Maturité technique", 150),
  standardColumn("businessMaturity", "Maturité métier", 150),
  standardColumn("costContainment", "Maîtrise des coûts MCO", 120),
];

export const DEFAULT_VISIBLE_COLUMNS = AVAILABLE_COLUMNS.filter((col) => col.visible).map((col) => col.field);
