import { createPinia, setActivePinia } from "pinia";
import type { GristColumnField } from "@/client/types.gen";
import { ApplicationAccessDeniedError } from "@/models/Application";
import { useApplicationStore } from "./applicationStore";
import { useStatisticsStore } from "./statisticsStore";
import * as downloadUtils from "@/utils/download-blob";

const appApi = vi.hoisted(() => ({
  applicationControllerFindOne: vi.fn(),
  applicationControllerGetMyPerms: vi.fn(),
  applicationControllerUpdate: vi.fn(),
  applicationControllerGetContactAdmin: vi.fn(),
  applicationControllerUpdateAllApplicationsQuality: vi.fn(),
}));
const {
  removeMock,
  exportPowerpointMock,
  exportExcelMock,
  exportHtmlMock,
  exportProductHtmlMock,
  gristSetupMock,
  gristTablesMock,
  fetchWithTimeoutMock,
  addErrorMessage,
  addSuccessMessage,
  push,
} = vi.hoisted(() => ({
  removeMock: vi.fn(),
  exportPowerpointMock: vi.fn(),
  exportExcelMock: vi.fn(),
  exportHtmlMock: vi.fn(),
  exportProductHtmlMock: vi.fn(),
  gristSetupMock: vi.fn(),
  gristTablesMock: vi.fn(),
  fetchWithTimeoutMock: vi.fn(),
  addErrorMessage: vi.fn(),
  addSuccessMessage: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/api/fetch-with-timeout", () => ({ fetchWithTimeout: fetchWithTimeoutMock }));

vi.mock("@/api/index", () => ({
  default: {
    ...appApi,
    applicationControllerRemove: removeMock,
    applicationControllerExportProductPowerpoint: exportPowerpointMock,
    applicationControllerExportExcel: exportExcelMock,
    applicationControllerExportHtml: exportHtmlMock,
    applicationControllerExportProductHtml: exportProductHtmlMock,
    gristControllerSetup: gristSetupMock,
    gristControllerTables: gristTablesMock,
  },
}));

vi.mock("@/router", () => ({
  default: { push },
}));

vi.mock("@/stores/toasterStore", () => ({
  useToasterStore: () => ({ addErrorMessage, addSuccessMessage }),
}));

describe("applicationStore.deleteApplication — retour d'erreur (#2542)", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    removeMock.mockReset();
    addErrorMessage.mockReset();
    addSuccessMessage.mockReset();
    push.mockReset();
  });

  it("relaie le message du backend quand la suppression est refusée (409)", async () => {
    const message = "L’historique des signalements empêche la suppression de l’application.";
    removeMock.mockResolvedValueOnce({
      response: { ok: false, status: 409 },
      error: {
        code: "APPLICATION_DELETE_REPORT_HISTORY",
        message: "Report history prevents deletion of this application.",
        statusCode: 409,
      },
    });

    await expect(useApplicationStore().deleteApplication("app-1")).rejects.toThrow(message);

    expect(addErrorMessage).toHaveBeenCalledWith(message);
    expect(push).not.toHaveBeenCalled();
  });

  it("garde le libellé générique pour les autres erreurs", async () => {
    removeMock.mockResolvedValueOnce({ response: { ok: false, status: 500 }, error: { message: "Internal server error" } });

    await expect(useApplicationStore().deleteApplication("app-1")).rejects.toThrow(
      "Erreur lors de la suppression définitive de l'application.",
    );

    expect(addErrorMessage).toHaveBeenCalledWith("Erreur lors de la suppression définitive de l'application.");
  });

  it.each([
    { failure: "réseau sans réponse", response: undefined, error: new TypeError("Failed to fetch") },
    { failure: "décodage après un HTTP 200", response: { ok: true, status: 200 }, error: new SyntaxError("Invalid JSON") },
  ])("ne confirme pas la suppression après une erreur $failure", async ({ response, error }) => {
    removeMock.mockResolvedValueOnce({ response, error });

    await expect(useApplicationStore().deleteApplication("app-1")).rejects.toThrow(
      "Erreur lors de la suppression définitive de l'application.",
    );

    expect(addErrorMessage).toHaveBeenCalledExactlyOnceWith("Erreur lors de la suppression définitive de l'application.");
    expect(addSuccessMessage).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("redirige vers la recherche et confirme après une suppression réussie", async () => {
    removeMock.mockResolvedValueOnce({ response: { ok: true, status: 204 } });

    await useApplicationStore().deleteApplication("app-1");

    expect(push).toHaveBeenCalledTimes(1);
    expect(addSuccessMessage).toHaveBeenCalledWith("Application supprimée définitivement avec succès.");
    expect(addErrorMessage).not.toHaveBeenCalled();
  });

  it("invalide le total déjà chargé avant de revenir au catalogue après une suppression", async () => {
    const statisticsStore = useStatisticsStore();
    statisticsStore.totalApplications = 42;
    let totalAtNavigation: number | null | undefined;
    push.mockImplementation(() => {
      totalAtNavigation = statisticsStore.totalApplications;
      return Promise.resolve();
    });
    removeMock.mockResolvedValueOnce({ response: { ok: true, status: 204 } });

    await useApplicationStore().deleteApplication("app-1");

    expect(push).toHaveBeenCalledExactlyOnceWith({ name: "recherche-application" });
    expect(totalAtNavigation).toBeNull();
    expect(statisticsStore.totalApplications).toBeNull();
    expect(addSuccessMessage).toHaveBeenCalledExactlyOnceWith("Application supprimée définitivement avec succès.");
  });

  it.each([404, 409, 500])("conserve le total déjà chargé si la suppression échoue avec HTTP %s", async (status) => {
    const statisticsStore = useStatisticsStore();
    statisticsStore.totalApplications = 42;
    removeMock.mockResolvedValueOnce({ response: { ok: false, status }, error: { message: "Suppression refusée" } });

    await expect(useApplicationStore().deleteApplication("app-1")).rejects.toThrow();

    expect(statisticsStore.totalApplications).toBe(42);
    expect(push).not.toHaveBeenCalled();
    expect(addSuccessMessage).not.toHaveBeenCalled();
  });
});

describe("applicationStore — versions HTML des exports", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    exportHtmlMock.mockReset();
    exportProductHtmlMock.mockReset();
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:export"), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("conserve tous les filtres et le tri de l'export, indépendamment de la pagination", async () => {
    exportHtmlMock.mockResolvedValueOnce({ response: { ok: true, status: 200 }, data: "<!doctype html><html lang='fr'></html>" });
    await useApplicationStore().downloadHtml({
      label: "Portail",
      page: 3,
      pageSize: 15,
      sortBy: "label",
      order: "desc",
      tag: [],
      hostingSite: undefined,
    });
    expect(exportHtmlMock).toHaveBeenCalledExactlyOnceWith({
      query: { label: "Portail", page: 3, pageSize: 0, sortBy: "label", order: "desc" },
      parseAs: "blob",
    });
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:export");
  });

  it("demande la même fiche produit par identifiant et signale une erreur avant tout téléchargement", async () => {
    exportProductHtmlMock.mockResolvedValueOnce({ response: { ok: false, status: 403 }, error: { message: "Forbidden" } });
    await expect(useApplicationStore().downloadProductHtml("app-1")).rejects.toThrow("Erreur lors de l’export de la fiche produit HTML.");
    expect(exportProductHtmlMock).toHaveBeenCalledExactlyOnceWith({ path: { applicationId: "app-1" }, parseAs: "blob" });
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });
});

describe("applicationStore.downloadProductPowerpoint — erreurs du client API", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    exportPowerpointMock.mockReset();
  });

  it.each([
    { failure: "réseau sans réponse", response: undefined, error: new TypeError("Failed to fetch") },
    { failure: "décodage après HTTP 200", response: { ok: true, status: 200 }, error: new SyntaxError("Invalid blob") },
  ])("signale l'échec $failure sans tenter de télécharger", async ({ response, error }) => {
    exportPowerpointMock.mockResolvedValueOnce({ response, error });

    await expect(useApplicationStore().downloadProductPowerpoint("app-1")).rejects.toThrow("Erreur lors de l'export PowerPoint.");
    expect(exportPowerpointMock).toHaveBeenCalledExactlyOnceWith({ path: { applicationId: "app-1" }, parseAs: "blob" });
  });
});

describe("applicationStore — synchronisation Grist", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    gristSetupMock.mockReset();
    gristTablesMock.mockReset();
    fetchWithTimeoutMock.mockReset().mockResolvedValue(new Response());
  });

  it("conserve les filtres et les cibles Grist sans modifier le contrat des exports", async () => {
    const report = { documents: [{ docId: "doc1", tableId: "RefApp", status: "ok", rowsWritten: 2 }] };
    gristSetupMock.mockResolvedValueOnce({ response: { ok: true, status: 200 }, data: report });
    const targets = [
      { docId: "doc1", tableId: "RefApp" },
      { docId: "doc2", newTable: true },
    ];
    const columns: GristColumnField[] = ["label", "status"];
    const result = await useApplicationStore().syncWithGrist(
      { shortName: "Portail", page: 2, tag: [], hostingSite: undefined },
      targets,
      columns,
    );
    expect(gristSetupMock).toHaveBeenCalledExactlyOnceWith({
      query: { shortName: "Portail", page: 2 },
      body: { targets, columns },
      fetch: expect.any(Function),
    });
    const request = new Request("https://refapp.test/api/v2/grist/setup");
    await gristSetupMock.mock.calls[0][0].fetch(request);
    expect(fetchWithTimeoutMock).toHaveBeenCalledExactlyOnceWith(request, undefined, 5 * 60_000);
    expect(result).toEqual(report);
  });

  it("laisse le backend choisir les tables par défaut quand aucune cible n'est fournie", async () => {
    gristSetupMock.mockResolvedValueOnce({ response: { ok: true, status: 200 }, data: { documents: [] } });
    await useApplicationStore().syncWithGrist();
    expect(gristSetupMock).toHaveBeenCalledExactlyOnceWith({
      query: {},
      body: { targets: undefined, columns: undefined },
      fetch: expect.any(Function),
    });
  });

  it("rend les documents et tables disponibles dans le profil", async () => {
    const documents = [{ docId: "doc1", tables: ["RefApp", "RefApp2"] }];
    gristTablesMock.mockResolvedValueOnce({ response: { ok: true, status: 200 }, data: documents });
    await expect(useApplicationStore().listGristTables()).resolves.toEqual(documents);
    expect(gristTablesMock).toHaveBeenCalledExactlyOnceWith();
  });

  it.each([
    { response: undefined, error: new TypeError("Failed to fetch") },
    { response: { ok: false, status: 403 }, error: { message: "Forbidden" } },
  ])("relaie les échecs Grist au composant sans confirmer une synchronisation", async ({ response, error }) => {
    gristSetupMock.mockResolvedValueOnce({ response, error });
    gristTablesMock.mockResolvedValueOnce({ response, error });
    await expect(useApplicationStore().syncWithGrist()).rejects.toThrow("Erreur lors de la synchronisation avec Grist.");
    await expect(useApplicationStore().listGristTables()).rejects.toThrow("Erreur lors de la lecture des documents Grist.");
  });
});

describe("applicationStore.downloadExcel — sélection exportée", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    exportExcelMock.mockReset();
    vi.spyOn(downloadUtils, "downloadBlob").mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  it("ne télécharge aucun export autorisé dans le périmètre précédent", async () => {
    const store = useApplicationStore();
    for (const mock of [exportExcelMock, exportHtmlMock, exportPowerpointMock, exportProductHtmlMock]) {
      mock.mockResolvedValueOnce({ response: { ok: true }, data: new Blob(["global"]) });
    }
    const downloads = [
      store.downloadExcel({}),
      store.downloadHtml({}),
      store.downloadProductPowerpoint("id"),
      store.downloadProductHtml("id"),
    ];
    store.resetApplications();
    await Promise.all(downloads);
    expect(downloadUtils.downloadBlob).not.toHaveBeenCalled();
  });

  it("demande le catalogue complet avec les fiches sans IQ et sans filtre d'écran ni pagination", async () => {
    exportExcelMock.mockResolvedValueOnce({ response: { ok: true }, data: new Blob(["xlsx"]) });
    await useApplicationStore().downloadExcel({ iq__isNull: true });
    expect(exportExcelMock).toHaveBeenCalledExactlyOnceWith({
      query: { iq__isNull: true, pageSize: 0 },
      parseAs: "blob",
      fetch: expect.any(Function),
    });
  });

  it("conserve le statut technologies et les autres filtres pour exporter toutes les pages", async () => {
    exportExcelMock.mockResolvedValueOnce({ response: { ok: true }, data: new Blob(["xlsx"]) });
    await useApplicationStore().downloadExcel({ technologyEolStatus: "eol", search: "portail", page: 2, pageSize: 15, order: "desc" });
    expect(exportExcelMock).toHaveBeenCalledExactlyOnceWith({
      query: { technologyEolStatus: "eol", search: "portail", page: 2, pageSize: 0, order: "desc" },
      parseAs: "blob",
      fetch: expect.any(Function),
    });
    expect(downloadUtils.downloadBlob).toHaveBeenCalledExactlyOnceWith(
      expect.any(Blob),
      expect.stringMatching(/^applications_export_.*\.xlsx$/),
    );
  });
});

describe("Chargement et mise à jour des fiches", () => {
  const current = { id: "app-1", label: "Portail" };
  const related = { id: "app-2", label: "Répertoire" };
  const success = { ok: true };
  const admin = { email: "contact@example.org" };
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.resetAllMocks();
    appApi.applicationControllerFindOne.mockResolvedValue({ response: success, data: current });
    appApi.applicationControllerGetMyPerms.mockResolvedValue({ response: success, data: ["read", "read"] });
  });

  it("charge les permissions par fiche sans perdre la sélection lors d'un préchargement", async () => {
    const store = useApplicationStore();
    expect(store.application).toBeUndefined();
    const pending = store.fetchApplication(current.id);
    expect(store.isLoading).toBe(true);
    await pending;
    expect(store.isLoading).toBe(false);
    appApi.applicationControllerFindOne.mockResolvedValueOnce({ response: success, data: related });
    const second = await store.fetchApplication(related.id, false);
    expect(appApi.applicationControllerGetMyPerms).toHaveBeenLastCalledWith({ path: { applicationId: related.id } });
    expect(second).toEqual({ ...related, myPerms: new Set(["read"]) });
    expect(store.application).toMatchObject(current);
    expect(store.applicationsById[related.id]).toEqual(second);
  });

  it.each([{ response: success }, { response: { ok: false }, data: current }])(
    "refuse la fiche incomplète ou invalide ($response.ok)",
    async (result) => {
      const store = useApplicationStore();
      appApi.applicationControllerFindOne.mockResolvedValueOnce(result);
      await expect(store.fetchApplication(current.id)).rejects.toThrow("récupération de l'application");
      expect(store.isLoading).toBe(false);
      expect(store.application).toBeUndefined();
      expect(appApi.applicationControllerGetMyPerms).not.toHaveBeenCalled();
    },
  );

  it.each(["applicationControllerFindOne", "applicationControllerGetMyPerms"] as const)(
    "purge la fiche en cache après un refus de %s",
    async (method) => {
      const store = useApplicationStore();
      await store.fetchApplication(current.id);
      appApi[method].mockResolvedValueOnce({ response: { ok: false, status: 403 } });
      await expect(store.fetchApplication(current.id)).rejects.toBeInstanceOf(ApplicationAccessDeniedError);
      expect(store.application).toBeUndefined();
      expect(store.applicationsById).toEqual({});
      expect(store.isLoading).toBe(false);
    },
  );

  it("écarte la fiche et les réponses en vol de l'ancien périmètre", async () => {
    const store = useApplicationStore();
    await store.fetchApplication(current.id);
    const pending = store.fetchApplication(current.id);
    store.resetApplications();
    await expect(pending).rejects.toThrow("périmètre");
    expect(store.applicationsById).toEqual({});
    expect(store.currentAppId).toBeUndefined();
    expect(store.isLoading).toBe(false);
  });

  it("associe le contact uniquement aux fiches déjà en mémoire", async () => {
    const store = useApplicationStore();
    appApi.applicationControllerGetContactAdmin.mockResolvedValue({ data: admin });
    await expect(store.getContactAdmin(related.id)).resolves.toEqual(admin);
    expect(store.applicationsById).toEqual({});
    await store.fetchApplication(current.id);
    await store.getContactAdmin(current.id);
    expect(store.application).toMatchObject({ ...current, contactAdmin: admin });
    appApi.applicationControllerGetContactAdmin.mockResolvedValueOnce({});
    await expect(store.getContactAdmin(current.id)).rejects.toThrow("administrateur à contacter");
    expect(store.application?.contactAdmin).toEqual(admin);
  });

  it("transmet les directions et réutilise les permissions de la fiche en mémoire", async () => {
    const store = useApplicationStore();
    await store.fetchApplication(current.id);
    const changes = { shortName: "PORT", businessDivisionIds: ["division"] };
    appApi.applicationControllerUpdate.mockResolvedValue({ response: success, data: { ...current, ...changes } });
    const updated = await store.patchApplication({ ...current, ...changes });
    expect(appApi.applicationControllerUpdate).toHaveBeenCalledWith({
      path: { applicationId: current.id },
      body: expect.objectContaining(changes),
    });
    expect(updated).toEqual({ ...current, ...changes, myPerms: new Set(["read"]) });
    expect(appApi.applicationControllerGetMyPerms).toHaveBeenCalledTimes(1);
    appApi.applicationControllerUpdate.mockResolvedValueOnce({ response: success, data: related });
    await store.patchApplication(related);
    expect(appApi.applicationControllerUpdate).toHaveBeenLastCalledWith({
      path: { applicationId: related.id },
      body: expect.objectContaining({ shortName: undefined, businessDivisionIds: [] }),
    });
    expect(appApi.applicationControllerGetMyPerms).toHaveBeenLastCalledWith({ path: { applicationId: related.id } });
  });

  it.each([
    { response: { ok: false }, error: { message: "refus" } },
    { response: success, error: undefined },
  ])("propage une mise à jour inutilisable ($response.ok)", async (result) => {
    appApi.applicationControllerUpdate.mockResolvedValueOnce(result);
    const pending = useApplicationStore().patchApplication(current);
    if (result.error) await expect(pending).rejects.toBe(result.error);
    else await expect(pending).rejects.toThrow("Aucune fiche reçue");
    expect(appApi.applicationControllerGetMyPerms).not.toHaveBeenCalled();
  });

  it("notifie l'échec du recalcul des indices et restitue le bilan en cas de réussite", async () => {
    appApi.applicationControllerUpdateAllApplicationsQuality.mockResolvedValueOnce({}).mockResolvedValueOnce({ data: "42 indices" });
    const store = useApplicationStore();
    await expect(store.patchApplicationsQuality()).rejects.toThrow("indices de qualité");
    expect(addErrorMessage).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("indices de qualité"));
    await expect(store.patchApplicationsQuality()).resolves.toBe("42 indices");
  });

  it("distingue la suppression effective de l'échec de navigation", async () => {
    removeMock.mockResolvedValue({ response: success });
    push.mockRejectedValue(new Error("route inaccessible"));
    await useApplicationStore().deleteApplication(current.id);
    expect(addSuccessMessage).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("supprimée"));
    expect(addErrorMessage).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("catalogue"));
  });
});

describe("Contenu des exports de fiche", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });
  afterEach(() => vi.restoreAllMocks());
  it("propose un téléchargement HTML et PowerPoint avec les noms et types de la fiche", async () => {
    const download = vi.spyOn(downloadUtils, "downloadBlob").mockImplementation(() => {});
    const result = { response: { ok: true }, data: "contenu" };
    exportPowerpointMock.mockResolvedValueOnce(result);
    exportProductHtmlMock.mockResolvedValueOnce(result);
    const store = useApplicationStore();
    await store.downloadProductPowerpoint("id");
    await store.downloadProductHtml("id");
    expect(download).toHaveBeenCalledWith(
      expect.objectContaining({ type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" }),
      "fiche-produit-id.pptx",
    );
    expect(download).toHaveBeenCalledWith(expect.objectContaining({ type: "text/html;charset=utf-8" }), "fiche-produit-id.html");
  });
  it.each([true, false])("interdit un téléchargement sans contenu (HTTP ok=%s)", async (ok) => {
    const download = vi.spyOn(downloadUtils, "downloadBlob").mockImplementation(() => {});
    const result = { response: { ok } };
    exportHtmlMock.mockResolvedValueOnce(result);
    exportPowerpointMock.mockResolvedValueOnce(result);
    exportProductHtmlMock.mockResolvedValueOnce(result);
    const store = useApplicationStore();
    await expect(store.downloadProductPowerpoint("id")).rejects.toThrow("PowerPoint");
    await expect(store.downloadProductHtml("id")).rejects.toThrow("HTML");
    await expect(store.downloadHtml({})).rejects.toThrow("HTML");
    expect(download).not.toHaveBeenCalled();
  });
});
