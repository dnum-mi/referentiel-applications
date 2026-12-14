import { cleanup, render, screen, waitFor, within } from "@testing-library/vue";
import { flushPromises } from "@vue/test-utils";
import { reactive, nextTick } from "vue";
import { Roles } from "@/client/types.gen";
import GlobalStats from "./GlobalStats.vue";

const { countApplications, countCompliances, countHostings, countActors, findEndOfLife } = vi.hoisted(() => ({
  countApplications: vi.fn(),
  countCompliances: vi.fn(),
  countHostings: vi.fn(),
  countActors: vi.fn(),
  findEndOfLife: vi.fn(),
}));

const userStore = reactive({
  canListTechnologies: false,
  user: {
    id: "user-1",
    role: Roles.READER as Roles,
    scopeOrganizationId: null as string | null,
    scopeOrganization: null as { path: string } | null,
  },
});

vi.mock("@/stores/userStore", () => ({ useUserStore: () => userStore }));
vi.mock("@/api/index", () => ({
  default: {
    applicationControllerSearch: countApplications,
    complianceControllerCountAllCompliances: countCompliances,
    hostingsControllerCountAllHostings: countHostings,
    actorControllerCountAllActors: countActors,
    endOfLifeControllerFindEndOfLifeApplications: findEndOfLife,
  },
}));

const count = (data: number) => ({ response: { ok: true }, data });
const response = (total: number) => ({ response: { ok: true }, data: { total } });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function renderStats() {
  return render(GlobalStats);
}

describe("GlobalStats — compteur des fins de vie", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userStore.canListTechnologies = false;
    userStore.user = { id: "user-1", role: Roles.READER, scopeOrganizationId: null, scopeOrganization: null };
    countApplications.mockResolvedValue(response(50));
    countCompliances.mockResolvedValue(count(7));
    countHostings.mockResolvedValue(count(8));
    countActors.mockResolvedValue(count(9));
    findEndOfLife.mockReset().mockResolvedValue(response(3));
  });
  afterEach(cleanup);

  it("conserve les autres statistiques sans appeler ni afficher les technologies non autorisées", async () => {
    renderStats();
    await screen.findByText("8");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(new Date().toLocaleDateString("fr-FR"));
    expect(screen.getAllByRole("term").map((term) => term.textContent)).toEqual([
      "Nombre d’applications",
      "Nombre d’acteurs",
      "Nombre de conformités",
      "Nombre d’hébergements",
    ]);
    expect(screen.getAllByRole("definition").map((value) => value.textContent)).toEqual(["50", "9", "7", "8"]);
    expect(countApplications).toHaveBeenCalledWith({ query: { pageSize: 1, iq__isNull: true } });
    const stats = screen.getByTestId("global-stats-data");
    expect(stats).not.toHaveTextContent("fin de vie");
    expect(findEndOfLife).not.toHaveBeenCalled();
  });

  it("compte les fins de vie avec le filtre API historique pour un utilisateur autorisé", async () => {
    userStore.canListTechnologies = true;
    renderStats();
    expect(await within(await screen.findByTestId("global-stats-item-4")).findByText("3")).toBeInTheDocument();
    expect(findEndOfLife).toHaveBeenCalledExactlyOnceWith({ query: { page: 0, pageSize: 1 } });
  });

  it("masque le compteur au retrait de la capacité et ignore la réponse en cours", async () => {
    const stale = deferred<ReturnType<typeof response>>();
    findEndOfLife.mockReturnValueOnce(stale.promise);
    userStore.canListTechnologies = true;
    renderStats();
    await screen.findByTestId("global-stats-data");

    userStore.canListTechnologies = false;
    stale.resolve(response(99));
    await flushPromises();
    expect(screen.getByTestId("global-stats-data")).not.toHaveTextContent("fin de vie");

    findEndOfLife.mockResolvedValueOnce(response(2));
    userStore.canListTechnologies = true;
    expect(await within(await screen.findByTestId("global-stats-item-4")).findByText("2")).toBeInTheDocument();
    expect(findEndOfLife).toHaveBeenCalledTimes(2);
  });

  it.each(["identité", "rôle", "périmètre"])("purge le compteur et ignore la réponse précédente au changement de %s", async (change) => {
    const stale = deferred<ReturnType<typeof response>>();
    const current = deferred<ReturnType<typeof response>>();
    findEndOfLife.mockResolvedValueOnce(response(3)).mockReturnValueOnce(stale.promise).mockReturnValueOnce(current.promise);
    userStore.canListTechnologies = true;
    renderStats();
    await within(await screen.findByTestId("global-stats-item-4")).findByText("3");

    userStore.user.id = "intermediate-user";
    if (change === "identité") userStore.user.id = "user-2";
    if (change === "rôle") userStore.user.role = Roles.ADMIN;
    if (change === "périmètre") {
      userStore.user = { ...userStore.user, scopeOrganizationId: "org-2", scopeOrganization: { path: "MI/DNUM" } };
    }

    await waitFor(() => expect(screen.getByTestId("global-stats-item-4")).toHaveTextContent("Chargement…"));
    current.resolve(response(2));
    await within(await screen.findByTestId("global-stats-item-4")).findByText("2");
    stale.resolve(response(99));
    await flushPromises();
    expect(within(screen.getByTestId("global-stats-item-4")).getByText("2")).toBeInTheDocument();
    expect(screen.getByTestId("global-stats-item-4")).not.toHaveTextContent("99");
  });

  it.each([
    ["HTTP", () => findEndOfLife.mockResolvedValueOnce({ response: { ok: false }, error: {} })],
    ["réseau rejetée", () => findEndOfLife.mockRejectedValueOnce(new TypeError("Failed to fetch"))],
    ["réseau sans réponse HTTP", () => findEndOfLife.mockResolvedValueOnce({ error: new TypeError("Failed to fetch") })],
    [
      "de décodage après HTTP 200",
      () => findEndOfLife.mockResolvedValueOnce({ response: { ok: true }, error: new SyntaxError("Invalid JSON") }),
    ],
  ] as const)("n'affiche pas un faux zéro après une erreur %s", async (_failure, failRequest) => {
    userStore.canListTechnologies = true;
    failRequest();
    renderStats();

    expect(await within(await screen.findByTestId("global-stats-item-4")).findByText("Indisponible")).toBeInTheDocument();
    expect(screen.getByTestId("global-stats-data")).toHaveTextContent("50");
    expect(screen.queryByTestId("global-stats-error")).not.toBeInTheDocument();
  });

  it("distingue zéro, grand nombre, absence de réponse et échec sans masquer les autres cartes", async () => {
    countActors.mockResolvedValueOnce({ response: { ok: true }, data: "0" });
    countApplications.mockResolvedValueOnce(response(1234567));
    countCompliances.mockRejectedValueOnce(new Error());
    countHostings.mockResolvedValueOnce({ response: { ok: true } });
    renderStats();
    await flushPromises();
    expect(screen.getAllByRole("definition").map((value) => value.textContent)).toEqual([
      new Intl.NumberFormat("fr-FR").format(1234567),
      "0",
      "Indisponible",
      "Indisponible",
    ]);
  });

  it("efface aussi les quatre totaux lors du changement de profil et ignore les réponses tardives", async () => {
    const stale = deferred<ReturnType<typeof count>>();
    countActors.mockReturnValueOnce(stale.promise);
    renderStats();
    await screen.findByText("50");
    userStore.user.id = "user-2";
    await nextTick();
    expect(screen.getAllByText("Chargement…")).toHaveLength(4);
    await screen.findByText("9");
    stale.resolve(count(123));
    await flushPromises();
    expect(screen.getByTestId("global-stats-item-1")).toHaveTextContent("9");
  });
});
