import { createPinia, setActivePinia } from "pinia";
import { useSavedFilterStore } from "./savedFilterStore";
import { useToasterStore } from "./toasterStore";

const api = vi.hoisted(() => ({
  savedFilterControllerFindAll: vi.fn(),
  savedFilterControllerCreate: vi.fn(),
  savedFilterControllerRename: vi.fn(),
  savedFilterControllerRemove: vi.fn(),
}));
vi.mock("@/api/index", () => ({ default: api }));

const response = { ok: true };
const first = { id: "1", name: "Portails", filters: { label: "Portail" } };
const second = { id: "2", name: "Paie", filters: { label: "Paie" } };
const results = [first, second];

beforeEach(async () => {
  setActivePinia(createPinia());
  vi.resetAllMocks();
  api.savedFilterControllerFindAll.mockResolvedValueOnce({ response, data: results });
  await useSavedFilterStore().fetchSavedFilters();
});

it("répercute le remplacement, le renommage puis la suppression sans altérer l'autre filtre", async () => {
  const store = useSavedFilterStore();
  const saved = { ...first, filters: { label: "Portail national" } };
  const renamed = { ...saved, name: "National" };
  api.savedFilterControllerCreate.mockResolvedValueOnce({ response, data: saved });
  api.savedFilterControllerRename.mockResolvedValueOnce({ response, data: renamed });
  api.savedFilterControllerRemove.mockResolvedValueOnce({ response });
  await expect(store.saveFilter(first.name, saved.filters)).resolves.toEqual(saved);
  expect(store.savedFilters).toEqual([second, saved]);
  await expect(store.renameFilter(first.id, renamed.name)).resolves.toEqual(renamed);
  expect(store.savedFilters).toEqual([second, renamed]);
  await store.deleteFilter(first.id);
  expect(store.savedFilters).toEqual([second]);
});

it.each([true, false])("conserve les filtres si le serveur ne renvoie pas les changements (HTTP ok=%s)", async (ok) => {
  const store = useSavedFilterStore();
  const result = { response: { ok } };
  api.savedFilterControllerFindAll.mockResolvedValueOnce(result);
  api.savedFilterControllerCreate.mockResolvedValueOnce(result);
  api.savedFilterControllerRename.mockResolvedValueOnce(result);
  api.savedFilterControllerRemove.mockResolvedValueOnce({ response: { ok: false } });
  await store.fetchSavedFilters();
  await expect(store.saveFilter(first.name, {})).resolves.toBeUndefined();
  await expect(store.renameFilter(first.id, "Nouveau")).rejects.toThrow("renommage");
  await store.deleteFilter(first.id);
  expect(store.savedFilters).toEqual(results);
  expect(store.isLoading).toBe(false);
  expect(useToasterStore().messages.map((m) => m.type)).toEqual(["error", "error"]);
});
