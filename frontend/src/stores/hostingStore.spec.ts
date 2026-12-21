import { createPinia, setActivePinia } from "pinia";
import type { HostingDto } from "@/client/types.gen";
import { useHostingStore } from "./hostingStore";

const { findAllMock, addErrorMessage, addSuccessMessage, api } = vi.hoisted(() => ({
  findAllMock: vi.fn(),
  addErrorMessage: vi.fn(),
  addSuccessMessage: vi.fn(),
  api: {
    applicationHostingsControllerCreate: vi.fn(),
    applicationHostingsControllerUpdate: vi.fn(),
    applicationHostingsControllerRemove: vi.fn(),
    hostingOptionControllerFindAll: vi.fn(),
    hostingsControllerCountAllHostings: vi.fn(),
  },
}));

vi.mock("@/api/index", () => ({
  default: { ...api, applicationHostingsControllerFindAll: findAllMock },
}));

vi.mock("@/stores/toasterStore", () => ({
  useToasterStore: () => ({ addErrorMessage, addSuccessMessage }),
}));

const hosting = (id: string) => ({ id }) as unknown as HostingDto;

const okResponse = (data: HostingDto[]) => ({
  response: { ok: true, statusText: "OK" },
  data,
});

describe("hostingStore — cloisonnement par fiche", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    findAllMock.mockReset();
    addErrorMessage.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  it("libère le spinner et notifie une erreur réseau", async () => {
    const error = new TypeError("Failed to fetch");
    findAllMock.mockRejectedValueOnce(error);
    const store = useHostingStore();
    await expect(store.fetchHostings("app-1")).rejects.toBe(error);
    expect(store.isLoading).toBe(false);
    expect(store.hostings).toEqual([]);
    expect(addErrorMessage).toHaveBeenCalledExactlyOnceWith("Erreur lors de la récupération des hébergements");
  });

  it("ne conserve pas les hébergements de la fiche précédente quand l'appel échoue", async () => {
    findAllMock.mockResolvedValueOnce(okResponse([hosting("h-1")]));
    const store = useHostingStore();
    await store.fetchHostings("app-1");

    findAllMock.mockResolvedValueOnce({
      response: { ok: false, statusText: "Forbidden" },
      error: {},
    });
    await expect(store.fetchHostings("app-2")).rejects.toThrow();

    expect(store.hostings).toStrictEqual([]);
  });

  it("ignore une réponse tardive qui ne concerne plus la fiche affichée", async () => {
    const store = useHostingStore();

    let releaseStale: (value: unknown) => void = () => {};
    findAllMock.mockReturnValueOnce(
      new Promise((resolve) => {
        releaseStale = resolve;
      }),
    );
    const stalePending = store.fetchHostings("app-1");

    findAllMock.mockResolvedValueOnce(okResponse([hosting("h-courant")]));
    await store.fetchHostings("app-2");
    expect(store.isLoading).toBe(true);

    releaseStale(okResponse([hosting("h-perime")]));
    await stalePending;
    expect(store.isLoading).toBe(false);

    expect(store.hostings).toStrictEqual([hosting("h-courant")]);
  });

  it("resetHostings vide le store et son rattachement", async () => {
    findAllMock.mockResolvedValueOnce(okResponse([hosting("h-1")]));
    const store = useHostingStore();
    await store.fetchHostings("app-1");

    store.resetHostings();

    expect(store.hostings).toStrictEqual([]);
    expect(store.hostingsApplicationId).toBeNull();
  });
});

describe("Catalogue et modifications d'hébergements", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.resetAllMocks();
  });

  it("distingue un total positif, zéro hébergement et une réponse vide", async () => {
    api.hostingsControllerCountAllHostings
      .mockResolvedValueOnce({ response: { ok: true }, data: 12 })
      .mockResolvedValueOnce({ response: { ok: true }, data: 0 })
      .mockResolvedValueOnce({ response: { ok: true } });
    const store = useHostingStore();
    await expect(store.countHostings()).resolves.toBe(12);
    await expect(store.countHostings()).resolves.toBe(0);
    await expect(store.countHostings()).resolves.toBeUndefined();
  });

  it("charge toutes les options par défaut et peut paginer sans réutiliser les anciens résultats", async () => {
    const results = [{ id: "option" }];
    api.hostingOptionControllerFindAll
      .mockResolvedValueOnce({ response: { ok: true }, data: { results } })
      .mockResolvedValueOnce({ response: { ok: true } });
    const store = useHostingStore();
    await expect(store.getAllHostingOptions()).resolves.toEqual(results);
    expect(api.hostingOptionControllerFindAll).toHaveBeenCalledWith({ query: { pageSize: 0 } });
    await expect(store.getAllHostingOptions({ pageSize: 15, page: 2 })).resolves.toEqual([]);
    expect(api.hostingOptionControllerFindAll).toHaveBeenLastCalledWith({ query: { pageSize: 15, page: 2 } });
    expect(store.hostingOptions).toEqual([]);
  });

  const applicationId = "app-1";
  const path = { applicationId, id: "h-1" };
  const body = { applicationId, isActive: true };
  it.each([
    {
      verb: "créé",
      call: api.applicationHostingsControllerCreate,
      action: () => useHostingStore().createHosting(applicationId, body),
      args: { path: { applicationId }, body },
    },
    {
      verb: "mis à jour",
      call: api.applicationHostingsControllerUpdate,
      action: () => useHostingStore().updateHosting(applicationId, path.id, body),
      args: { path, body },
    },
    {
      verb: "supprimé",
      call: api.applicationHostingsControllerRemove,
      action: () => useHostingStore().deleteHosting(applicationId, path.id),
      args: { path },
    },
  ])("recharge la fiche une fois l'hébergement $verb", async ({ verb, call, action, args }) => {
    call.mockResolvedValueOnce({ response: { ok: true } });
    findAllMock.mockResolvedValueOnce({ response: { ok: true } });
    const pending = action();
    const store = useHostingStore();
    expect(store.isLoading).toBe(true);
    await pending;
    expect(call).toHaveBeenCalledExactlyOnceWith(args);
    expect(findAllMock).toHaveBeenCalledExactlyOnceWith({ path: { applicationId } });
    expect(store.hostings).toEqual([]);
    expect(store.isLoading).toBe(false);
    expect(addSuccessMessage).toHaveBeenCalledWith(expect.stringContaining(verb));
  });
});
