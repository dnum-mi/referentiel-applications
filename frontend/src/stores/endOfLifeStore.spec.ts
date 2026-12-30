import { createPinia, setActivePinia } from "pinia";
import { reactive } from "vue";
import { Roles, type EndOfLifeApplicationDto } from "@/client/types.gen";
import { markApiErrorHandled } from "@/utils/api-error";
import { useEndOfLifeStore } from "./endOfLifeStore";

const { findApplicationsMock, exportApplicationsMock, downloadBlob, addErrorMessage } = vi.hoisted(() => ({
  findApplicationsMock: vi.fn(),
  exportApplicationsMock: vi.fn(),
  downloadBlob: vi.fn(),
  addErrorMessage: vi.fn(),
}));
const userStore = reactive({
  canListTechnologies: true,
  dataExport: true,
  hasPermissions: () => userStore.dataExport,
  user: {
    id: "user-1",
    role: Roles.ADMIN as Roles,
    scopeOrganizationId: null as string | null,
    scopeOrganization: null as { path: string } | null,
  },
});

vi.mock("@/api/index", () => ({
  default: {
    endOfLifeControllerFindEndOfLifeApplications: findApplicationsMock,
    endOfLifeControllerExportEndOfLifeApplications: exportApplicationsMock,
  },
}));
vi.mock("@/utils/download-blob", () => ({ downloadBlob }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage }) }));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => userStore }));

function application(id: string): EndOfLifeApplicationDto {
  return { id, label: id, shortName: id, organizationPaths: [], worstStatus: "eol", technologies: [] };
}

const okResponse = (id: string) => ({ response: { ok: true }, data: { results: [application(id)], total: 1 } });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe("endOfLifeStore — capacité, identité et périmètre", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    userStore.canListTechnologies = true;
    userStore.dataExport = true;
    userStore.user = { id: "user-1", role: Roles.ADMIN, scopeOrganizationId: null, scopeOrganization: null };
    findApplicationsMock.mockReset();
    exportApplicationsMock.mockReset();
    downloadBlob.mockReset();
    addErrorMessage.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  it("efface une ancienne page si la réponse courante est vide", async () => {
    findApplicationsMock.mockResolvedValueOnce(okResponse("ancienne")).mockResolvedValueOnce({ response: { ok: true } });
    const store = useEndOfLifeStore();
    await store.fetchApplications();
    await store.fetchApplications();
    expect(store.applications).toEqual([]);
    expect(store.total).toBe(0);
  });

  it("ignore les erreurs devenues sans objet après un changement de contexte", async () => {
    findApplicationsMock.mockRejectedValueOnce(new Error("ancienne recherche"));
    exportApplicationsMock.mockRejectedValueOnce(new Error("ancien export"));
    const store = useEndOfLifeStore();
    const searches = Promise.all([store.fetchApplications(), store.downloadExcel()]);
    userStore.canListTechnologies = false;
    await searches;
    expect(addErrorMessage).not.toHaveBeenCalled();
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(store.isExporting).toBe(false);
  });

  it("ne fait aucun appel sans autorisation", async () => {
    userStore.canListTechnologies = false;
    const store = useEndOfLifeStore();
    await store.fetchApplications();
    expect(findApplicationsMock).not.toHaveBeenCalled();
    expect(store.applications).toEqual([]);
    expect(store.isLoading).toBe(false);
  });

  it("purge les données dès le retrait de la capacité et ignore la réponse en cours", async () => {
    const pending = deferred<ReturnType<typeof okResponse>>();
    findApplicationsMock.mockResolvedValueOnce(okResponse("visible")).mockReturnValueOnce(pending.promise);
    const store = useEndOfLifeStore();
    await store.fetchApplications();
    expect(findApplicationsMock).toHaveBeenCalledWith({ query: { status: "all" } });
    expect(store.applications).toEqual([application("visible")]);

    userStore.canListTechnologies = false;
    expect(store.applications).toEqual([]);
    expect(store.total).toBe(0);

    userStore.canListTechnologies = true;
    const loading = store.fetchApplications();
    userStore.canListTechnologies = false;
    pending.resolve(okResponse("réponse-révoquée"));
    await loading;
    expect(store.applications).toEqual([]);
    expect(store.isLoading).toBe(false);
  });

  it.each(["identité", "rôle", "périmètre"])("ignore une réponse après changement de %s", async (change) => {
    const stale = deferred<ReturnType<typeof okResponse>>();
    findApplicationsMock.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(okResponse("nouveau-contexte"));
    const store = useEndOfLifeStore();
    const oldRequest = store.fetchApplications();

    if (change === "identité") userStore.user.id = "user-2";
    if (change === "rôle") userStore.user.role = Roles.READER;
    if (change === "périmètre") {
      userStore.user.scopeOrganizationId = "org-2";
      userStore.user.scopeOrganization = { path: "MI/DNUM" };
    }
    expect(store.isLoading).toBe(false);
    await store.fetchApplications();
    stale.resolve(okResponse("ancien-contexte"));
    await oldRequest;

    expect(store.applications).toEqual([application("nouveau-contexte")]);
    expect(store.total).toBe(1);
    expect(store.isLoading).toBe(false);
  });

  it("un ancien filtre ne remplace pas la réponse du filtre courant", async () => {
    const stale = deferred<ReturnType<typeof okResponse>>();
    findApplicationsMock.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(okResponse("filtre-courant"));
    const store = useEndOfLifeStore();
    const oldRequest = store.fetchApplications({ search: "ancien" });
    await store.fetchApplications({ search: "courant" });
    stale.resolve(okResponse("ancien-filtre"));
    await oldRequest;

    expect(store.applications).toEqual([application("filtre-courant")]);
  });

  it("ne conserve aucune donnée après un refus de l'API", async () => {
    findApplicationsMock.mockResolvedValueOnce(okResponse("ancienne-liste")).mockResolvedValueOnce({ response: { ok: false }, error: {} });
    const store = useEndOfLifeStore();
    await store.fetchApplications();
    await store.fetchApplications();
    expect(store.applications).toEqual([]);
    expect(store.total).toBe(0);
    expect(store.isLoading).toBe(false);
    expect(addErrorMessage).toHaveBeenCalledOnce();
  });

  it("annule aussi l’export en cours lorsque la consultation est refusée par le serveur", async () => {
    const pending = deferred<{ response: { ok: boolean }; data: Blob }>();
    exportApplicationsMock.mockReturnValueOnce(pending.promise);
    findApplicationsMock.mockResolvedValueOnce({
      response: { ok: false, status: 403 },
      error: markApiErrorHandled({ code: "PERMISSION_DENIED", params: { permissions: ["TechnologyList"] } }),
    });
    const store = useEndOfLifeStore();
    const download = store.downloadExcel();
    await store.fetchApplications();
    pending.resolve({ response: { ok: true }, data: new Blob(["ancien-contexte"]) });
    await download;
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(store.isExporting).toBe(false);
    expect(addErrorMessage).not.toHaveBeenCalled();
  });

  it("efface la liste si l’export révèle une perte d’accès et laisse l’intercepteur expliquer le refus", async () => {
    findApplicationsMock.mockResolvedValueOnce(okResponse("ancienne-liste"));
    exportApplicationsMock.mockResolvedValueOnce({
      response: { ok: false, status: 403 },
      error: markApiErrorHandled({ code: "PERMISSION_DENIED", params: { permissions: ["TechnologyList"] } }),
    });
    const store = useEndOfLifeStore();
    await store.fetchApplications();
    await store.downloadExcel();
    expect(store.applications).toEqual([]);
    expect(store.total).toBe(0);
    expect(store.isExporting).toBe(false);
    expect(addErrorMessage).not.toHaveBeenCalled();
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it("préserve les résultats quand seul le droit d’export a été retiré", async () => {
    findApplicationsMock.mockResolvedValueOnce(okResponse("visible"));
    exportApplicationsMock.mockResolvedValueOnce({
      response: { ok: false, status: 403 },
      error: markApiErrorHandled({ code: "DATA_EXPORT_FORBIDDEN" }),
    });
    const store = useEndOfLifeStore();
    await store.fetchApplications();
    await store.downloadExcel();
    expect(store.applications).toEqual([application("visible")]);
    expect(store.isExporting).toBe(false);
    expect(addErrorMessage).not.toHaveBeenCalled();
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it("termine le chargement et notifie une erreur réseau", async () => {
    findApplicationsMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const store = useEndOfLifeStore();
    await store.fetchApplications();
    expect(store.isLoading).toBe(false);
    expect(store.applications).toEqual([]);
    expect(addErrorMessage).toHaveBeenCalledOnce();
  });

  it.each(["TechnologyList", "DataExport"])("n'exporte pas sans %s", async (permission) => {
    if (permission === "TechnologyList") userStore.canListTechnologies = false;
    else userStore.dataExport = false;
    const store = useEndOfLifeStore();
    expect(store.canExport).toBe(false);
    await store.downloadExcel();
    expect(exportApplicationsMock).not.toHaveBeenCalled();
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it("exporte toutes les pages avec les filtres et le tri courants", async () => {
    exportApplicationsMock.mockResolvedValueOnce({ response: { ok: true }, data: new Blob(["xlsx"]) });
    const store = useEndOfLifeStore();
    await store.downloadExcel({
      page: 3,
      pageSize: 15,
      status: "eol-soon",
      organization: "MI/DNUM",
      search: "Node",
      sortBy: "label",
      order: "desc",
    });
    expect(exportApplicationsMock).toHaveBeenCalledExactlyOnceWith({
      query: { status: "eol-soon", organization: "MI/DNUM", search: "Node", sortBy: "label", order: "desc" },
      parseAs: "blob",
    });
    expect(downloadBlob).toHaveBeenCalledExactlyOnceWith(
      expect.any(Blob),
      expect.stringMatching(/^technologies_export_\d{4}-\d{2}-\d{2}\.xlsx$/),
    );
    expect(store.isExporting).toBe(false);
  });

  it("ignore les clics répétés pendant la préparation du fichier", async () => {
    const pending = deferred<{ response: { ok: boolean }; data: Blob }>();
    exportApplicationsMock.mockReturnValueOnce(pending.promise);
    const store = useEndOfLifeStore();
    const download = store.downloadExcel();
    expect(store.isExporting).toBe(true);
    await store.downloadExcel();
    expect(exportApplicationsMock).toHaveBeenCalledTimes(1);
    pending.resolve({ response: { ok: true }, data: new Blob(["xlsx"]) });
    await download;
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    expect(store.isExporting).toBe(false);
  });

  it.each(["identité", "rôle", "périmètre", "TechnologyList", "DataExport"])(
    "ne télécharge pas une réponse devenue obsolète après changement de %s",
    async (change) => {
      const pending = deferred<{ response: { ok: boolean }; data: Blob }>();
      exportApplicationsMock.mockReturnValueOnce(pending.promise);
      const store = useEndOfLifeStore();
      const download = store.downloadExcel();
      if (change === "identité") userStore.user.id = "user-2";
      if (change === "rôle") userStore.user.role = Roles.READER;
      if (change === "périmètre") userStore.user.scopeOrganizationId = "org-2";
      if (change === "TechnologyList") userStore.canListTechnologies = false;
      if (change === "DataExport") userStore.dataExport = false;
      pending.resolve({ response: { ok: true }, data: new Blob(["ancien-contexte"]) });
      await download;
      expect(downloadBlob).not.toHaveBeenCalled();
      expect(store.isExporting).toBe(false);
    },
  );

  it.each([
    ["HTTP", () => exportApplicationsMock.mockResolvedValueOnce({ response: { ok: false }, error: {} })],
    ["réseau", () => exportApplicationsMock.mockRejectedValueOnce(new TypeError("Failed to fetch"))],
  ])("libère l'export après une erreur %s et permet de réessayer", async (_, setup) => {
    setup();
    const store = useEndOfLifeStore();
    await expect(store.downloadExcel()).rejects.toThrow();
    expect(store.isExporting).toBe(false);
    expect(downloadBlob).not.toHaveBeenCalled();
    exportApplicationsMock.mockResolvedValueOnce({ response: { ok: true }, data: new Blob(["xlsx"]) });
    await store.downloadExcel();
    expect(downloadBlob).toHaveBeenCalledTimes(1);
  });
});
