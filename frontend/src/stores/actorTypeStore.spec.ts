import { createPinia, setActivePinia } from "pinia";
import { useActorTypeStore } from "./actorTypeStore";

const api = vi.hoisted(() => ({ actorTypeControllerFindAll: vi.fn(), actorTypeControllerFindOne: vi.fn() }));
vi.mock("@/api/index.js", () => ({ default: api }));

const actorType = { id: "metier", label: "Référent métier" };

describe("Types d'acteurs", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  it("réserve les types système à la demande explicite de la matrice", async () => {
    const store = useActorTypeStore();
    const system = { id: "default", label: "Non acteur" };
    api.actorTypeControllerFindAll
      .mockResolvedValueOnce({ response: { ok: true }, data: { results: [actorType] } })
      .mockResolvedValueOnce({ response: { ok: true }, data: { results: [actorType, system] } });
    const pending = store.fetchAll();
    expect(store.isLoading).toBe(true);
    await pending;
    expect(api.actorTypeControllerFindAll).toHaveBeenCalledWith({ query: { pageSize: 0, includeSystem: false } });
    expect(store.actorTypes).toEqual([actorType]);
    await store.fetchAll(true);
    expect(api.actorTypeControllerFindAll).toHaveBeenLastCalledWith({ query: { pageSize: 0, includeSystem: true } });
    expect(store.actorTypes).toEqual([actorType, system]);
    expect(store.isLoading).toBe(false);
    expect(store.error).toBeNull();
  });

  it("récupère un type par identifiant sans remplacer la liste", async () => {
    api.actorTypeControllerFindOne.mockResolvedValue({ response: { ok: true }, data: actorType });
    const store = useActorTypeStore();
    await expect(store.fetchById(actorType.id)).resolves.toEqual(actorType);
    expect(api.actorTypeControllerFindOne).toHaveBeenCalledWith({ path: { id: actorType.id } });
    expect(store.actorTypes).toEqual([]);
  });

  it.each([{ ok: false }, { ok: true }])("signale une réponse sans données (HTTP ok=$ok)", async (response) => {
    api.actorTypeControllerFindAll.mockResolvedValue({ response });
    api.actorTypeControllerFindOne.mockResolvedValue({ response });
    const store = useActorTypeStore();
    await store.fetchAll();
    expect(store.error).toBe("Erreur inconnue");
    expect(store.isLoading).toBe(false);
    await expect(store.fetchById("absent")).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledTimes(2);
  });
});
