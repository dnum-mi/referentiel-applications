import { nextTick } from "vue";
import { useColumnPreferences } from "./use-column-preferences";
import { DEFAULT_VISIBLE_COLUMNS } from "@/types/columns";

const permissions = vi.hoisted(() => vi.fn().mockReturnValue(true));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => ({ authenticated: true, hasPermissions: permissions }) }));

describe("préférences de largeur des colonnes", () => {
  beforeEach(async () => {
    useColumnPreferences().resetToDefaults();
    await nextTick();
    localStorage.clear();
  });

  it("partage et enregistre le réglage en conservant la visibilité choisie", async () => {
    const preferences = useColumnPreferences();
    preferences.setVisibleColumns(["label", "status"]);
    preferences.setColumnWidth("label", "425px");
    await nextTick();
    expect(useColumnPreferences().tableColumns.value).toEqual([
      { field: "label", header: "Nom", sortable: true, width: "425px" },
      { field: "status", header: "Statut", sortable: true, width: "200px" },
    ]);
    expect(JSON.parse(localStorage.getItem("app-table-column-preferences") ?? "{}")).toEqual({
      visibleColumns: ["label", "status"],
      columnWidths: { label: "425px" },
    });
  });

  it("rejette les colonnes inconnues et les valeurs CSS non numériques", () => {
    const preferences = useColumnPreferences();
    preferences.setColumnWidth("label", "auto;display:none");
    preferences.setColumnWidth("inconnue", "300px");
    expect(preferences.getColumnWidth("label")).toBe(300);
    expect(preferences.getColumnWidth("inconnue")).toBe(200);
  });

  it("écarte les colonnes réservées si la permission est absente", () => {
    permissions.mockReturnValue(false);
    try {
      const prefs = useColumnPreferences();
      const names = prefs.availableColumns.value.map((column) => column.field);
      expect(names).toContain("label");
      expect(names).not.toContain("hostingDisplay");
    } finally {
      permissions.mockReturnValue(true);
    }
  });

  it("réinitialise les largeurs et les colonnes affichées", () => {
    const preferences = useColumnPreferences();
    preferences.setVisibleColumns(["label"]);
    preferences.setColumnWidth("label", "500px");
    preferences.resetToDefaults();
    expect(preferences.visibleColumnFields.value).toEqual(DEFAULT_VISIBLE_COLUMNS);
    expect(preferences.getColumnWidth("label")).toBe(300);
  });
});

describe("Chargement des préférences du tableau", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  async function restore(raw: string) {
    localStorage.setItem("app-table-column-preferences", raw);
    vi.resetModules();
    return (await import("./use-column-preferences")).useColumnPreferences();
  }
  it("restaure les largeurs et permet de masquer puis réafficher une colonne", async () => {
    const prefs = await restore(JSON.stringify({ visibleColumns: ["label", "status"], columnWidths: { label: "415px" } }));
    expect(prefs.getColumnWidth("label")).toBe(415);
    prefs.toggleColumn("label");
    expect(prefs.isColumnVisible("label")).toBe(false);
    expect(prefs.visibleColumnFields.value).toEqual(["status"]);
    prefs.toggleColumn("label");
    expect(prefs.isColumnVisible("label")).toBe(true);
  });

  it("applique les valeurs par défaut à une ancienne configuration vide", async () => {
    const prefs = await restore("{}");
    expect(prefs.visibleColumnFields.value).toEqual(DEFAULT_VISIBLE_COLUMNS);
    expect(prefs.getColumnWidth("label")).toBe(300);
  });
  it("reste utilisable malgré des préférences illisibles et une sauvegarde indisponible", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const prefs = await restore("{ancien format}");
    expect(prefs.visibleColumnFields.value).toEqual(DEFAULT_VISIBLE_COLUMNS);
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("quota");
    });
    prefs.setVisibleColumns(["label"]);
    await nextTick();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("load column"), expect.any(Error));
    expect(log).toHaveBeenCalledWith(expect.stringContaining("save column"), expect.any(Error));
    expect(prefs.visibleColumnFields.value).toEqual(["label"]);
  });
});
