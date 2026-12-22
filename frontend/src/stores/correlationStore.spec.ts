import { createPinia, setActivePinia } from "pinia";
import { useCorrelationStore } from "./correlationStore";
import { useToasterStore } from "./toasterStore";

const api = vi.hoisted(() => ({
  correlationSuggestionControllerFindAll: vi.fn(),
  correlationSuggestionControllerAccept: vi.fn(),
  correlationSuggestionControllerReject: vi.fn(),
  correlationSuggestionControllerRun: vi.fn(),
}));
vi.mock("@/api/index", () => ({ default: api }));

const response = { ok: true, status: 200 };
const data = { id: "suggestion" };
const conflicts = [
  { status: 500, text: "Erreur lors" },
  { status: 200, text: "Erreur lors" },
  { status: 409, text: "revue par ailleurs" },
  { status: 404, text: "n'existe plus" },
];

beforeEach(() => {
  setActivePinia(createPinia());
  vi.resetAllMocks();
});

it("conserve les suggestions chargées si la page suivante est indisponible", async () => {
  api.correlationSuggestionControllerFindAll.mockResolvedValueOnce({ data: { results: [data], total: 42 } }).mockResolvedValueOnce({});
  const store = useCorrelationStore();
  const request = store.fetchSuggestions();
  expect(store.isLoading).toBe(true);
  await request;
  expect(api.correlationSuggestionControllerFindAll).toHaveBeenCalledWith({ query: {} });
  await store.fetchSuggestions({ page: 1 });
  expect(store.suggestions).toEqual([data]);
  expect(store.total).toBe(42);
  expect(store.isLoading).toBe(false);
});

it("retire les suggestions de l’ancien périmètre et ignore sa dernière réponse", async () => {
  api.correlationSuggestionControllerFindAll.mockResolvedValue({ data: { results: [data], total: 42 } });
  const store = useCorrelationStore();
  await store.fetchSuggestions();
  const request = store.fetchSuggestions({ page: 1 });
  store.resetSuggestions();
  await request;
  expect(store.suggestions).toEqual([]);
  expect(store.total).toBe(0);
  expect(store.isLoading).toBe(false);
});

it("efface les suggestions en mémoire lorsque le serveur refuse leur accès", async () => {
  api.correlationSuggestionControllerFindAll
    .mockResolvedValueOnce({ data: { results: [data], total: 42 } })
    .mockResolvedValueOnce({ response: { status: 403 } });
  const store = useCorrelationStore();
  await store.fetchSuggestions();
  await expect(store.fetchSuggestions()).rejects.toThrow("Accès refusé");
  expect(store.suggestions).toEqual([]);
  expect(store.total).toBe(0);
  expect(store.isLoading).toBe(false);
});

describe.each([
  { name: "acceptée", call: api.correlationSuggestionControllerAccept, review: () => useCorrelationStore().acceptSuggestion(data.id) },
  { name: "rejetée", call: api.correlationSuggestionControllerReject, review: () => useCorrelationStore().rejectSuggestion(data.id) },
])("Suggestion $name", ({ name, call, review }) => {
  it("transmet la décision et confirme le résultat", async () => {
    call.mockResolvedValueOnce({ response, data });
    await expect(review()).resolves.toEqual(data);
    expect(call).toHaveBeenCalledExactlyOnceWith({ path: data });
    expect(useToasterStore().messages[0].description).toContain(name);
  });
  it.each(conflicts)("explique l'absence de résultat avec HTTP $status", async ({ status, text }) => {
    call.mockResolvedValueOnce({ response: { ok: status === 200, status } });
    await expect(review()).resolves.toBeUndefined();
    expect(useToasterStore().messages[0]).toMatchObject({ type: "error", description: expect.stringContaining(text) });
  });
});

it("indique la progression de détection et son bilan", async () => {
  const counts = { createdCount: 2, updatedCount: 5 };
  api.correlationSuggestionControllerRun.mockResolvedValueOnce({ response, data: counts });
  const store = useCorrelationStore();
  const pending = store.runDetection();
  expect(store.isDetectionRunning).toBe(true);
  await expect(pending).resolves.toEqual(counts);
  expect(store.isDetectionRunning).toBe(false);
  expect(useToasterStore().messages[0].description).toMatch(/2 nouvelle.*5 rafraîchie/);
});

it.each([200, 409, 500])("libère l'action de détection sans bilan (HTTP %s)", async (status) => {
  api.correlationSuggestionControllerRun.mockResolvedValueOnce({ response: { status, ok: status === 200 } });
  const store = useCorrelationStore();
  await expect(store.runDetection()).resolves.toBeUndefined();
  expect(store.isDetectionRunning).toBe(false);
  expect(useToasterStore().messages[0].description).toContain(status === 409 ? "déjà en cours" : "Erreur lors du lancement");
});
