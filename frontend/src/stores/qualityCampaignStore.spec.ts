import { createPinia, setActivePinia } from "pinia";
import { useQualityCampaignStore } from "./qualityCampaignStore";
import { useToasterStore } from "./toasterStore";

const api = vi.hoisted(() => ({
  qualityCampaignControllerFindAll: vi.fn(),
  qualityCampaignControllerCreate: vi.fn(),
  qualityCampaignControllerUpdate: vi.fn(),
  qualityCampaignControllerUpdateStatus: vi.fn(),
  qualityCampaignControllerRemove: vi.fn(),
  qualityCampaignControllerPreview: vi.fn(),
  qualityCampaignControllerSendSponsorReport: vi.fn(),
}));
vi.mock("@/api/index", () => ({ default: api }));

const body = { name: "Qualité 2026", filters: { label: "Paie" }, startDate: new Date("2026-02-01") };
const path = { id: "campagne" };
const campaign = { ...path, ...body };
const success = { ok: true };
const empty = { response: success };
const failure = { response: { ok: false, status: 409 }, error: { message: "Conflit" } };
const page = { response: success, data: { results: [campaign, { id: "autre" }], total: 42 } };

beforeEach(() => {
  vi.resetAllMocks();
  setActivePinia(createPinia());
});

it("conserve la liste et le total jusqu'à réception d'une nouvelle page", async () => {
  api.qualityCampaignControllerFindAll.mockResolvedValueOnce(page).mockResolvedValueOnce(failure);
  const store = useQualityCampaignStore();
  const search = store.fetchCampaigns();
  expect(store.isLoading).toBe(true);
  await search;
  expect(api.qualityCampaignControllerFindAll).toHaveBeenCalledWith({ query: { page: 0, pageSize: 15 } });
  const query = { page: 2, pageSize: 10, sortBy: "name", order: "desc" as const };
  await store.fetchCampaigns(query.page, query.pageSize, query.sortBy, query.order);
  expect(api.qualityCampaignControllerFindAll).toHaveBeenLastCalledWith({ query });
  expect(store.campaigns).toEqual(page.data.results);
  expect(store.total).toBe(42);
  expect(store.isLoading).toBe(false);
});

it("retire uniquement la campagne dont la suppression est confirmée", async () => {
  const store = useQualityCampaignStore();
  api.qualityCampaignControllerFindAll.mockResolvedValueOnce(page);
  api.qualityCampaignControllerRemove.mockResolvedValueOnce(failure).mockResolvedValueOnce(empty);
  await store.fetchCampaigns();
  await expect(store.deleteCampaign(path.id)).resolves.toBe(false);
  expect(store.campaigns).toEqual(page.data.results);
  expect(useToasterStore().messages[0]).toMatchObject({ type: "error", description: expect.stringMatching(/suppression/) });
  await expect(store.deleteCampaign(path.id)).resolves.toBe(true);
  expect(api.qualityCampaignControllerRemove).toHaveBeenCalledWith({ path });
  expect(store.campaigns).toEqual([{ id: "autre" }]);
});

const changes = { message: null, endDate: null };
const operations = [
  {
    name: "création",
    request: api.qualityCampaignControllerCreate,
    args: { body },
    run: () => useQualityCampaignStore().createCampaign(body),
    data: campaign,
    message: "Campagne « Qualité 2026 » créée.",
  },
  {
    name: "effacement des champs facultatifs",
    request: api.qualityCampaignControllerUpdate,
    args: { path, body: changes },
    run: () => useQualityCampaignStore().updateCampaign(path.id, changes),
    data: { ...campaign, ...changes },
    message: "Campagne mise à jour.",
  },
  {
    name: "changement de statut",
    request: api.qualityCampaignControllerUpdateStatus,
    args: { path, body: { status: "done" } },
    run: () => useQualityCampaignStore().updateCampaignStatus(path.id, "done"),
    data: { ...campaign, status: "done" },
    message: "Statut de la campagne mis à jour.",
  },
  {
    name: "rapport sponsor",
    request: api.qualityCampaignControllerSendSponsorReport,
    args: { path },
    run: () => useQualityCampaignStore().sendSponsorReport(path.id),
    data: { sent: true },
    message: "Rapport de résultats envoyé au sponsor.",
  },
  {
    name: "aperçu",
    request: api.qualityCampaignControllerPreview,
    args: { path },
    run: () => useQualityCampaignStore().previewCampaign(path.id),
    data: { total: 42 },
    message: null,
  },
];
describe.each(operations)("$name", ({ request, args, run, data, message }) => {
  it("envoie les paramètres, renvoie les données et réserve les confirmations aux mutations", async () => {
    request.mockResolvedValueOnce({ response: success, data });
    await expect(run()).resolves.toEqual(data);
    expect(request).toHaveBeenCalledExactlyOnceWith(args);
    const messages = useToasterStore().messages;
    expect(messages.map((m) => m.description)).toEqual(message ? [message] : []);
  });
  it.each([failure, empty])("ne confirme pas une réponse inutilisable (HTTP ok=$response.ok)", async (result) => {
    request.mockResolvedValueOnce(result);
    await expect(run()).resolves.toBeUndefined();
    expect(useToasterStore().messages).toEqual([expect.objectContaining({ type: "error", description: expect.stringMatching(/^Erreur/) })]);
  });
});
