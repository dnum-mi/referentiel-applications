import { cleanup, render, screen, waitFor } from "@testing-library/vue";
import { flushPromises } from "@vue/test-utils";
import { reactive } from "vue";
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
vi.mock("@/stores/statisticsStore", () => ({ useStatisticsStore: () => ({ totalApplications: 50, countApplications, countCompliances }) }));
vi.mock("@/stores/hostingStore", () => ({ useHostingStore: () => ({ countHostings }) }));
vi.mock("@/api/index", () => ({
  default: { actorControllerCountAllActors: countActors, endOfLifeControllerFindEndOfLifeApplications: findEndOfLife },
}));

const response = (total: number) => ({ response: { ok: true }, data: { total } });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function renderStats() {
  return render(GlobalStats, { global: { stubs: { RouterLink: true } } });
}

describe("GlobalStats — compteur des fins de vie", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userStore.canListTechnologies = false;
    userStore.user = { id: "user-1", role: Roles.READER, scopeOrganizationId: null, scopeOrganization: null };
    countApplications.mockResolvedValue(undefined);
    countCompliances.mockResolvedValue(7);
    countHostings.mockResolvedValue(8);
    countActors.mockResolvedValue({ response: { ok: true }, data: 9 });
    findEndOfLife.mockReset().mockResolvedValue(response(3));
  });
  afterEach(cleanup);

  it("conserve les autres statistiques sans appeler ni afficher les technologies non autorisées", async () => {
    renderStats();
    const stats = await screen.findByTestId("global-stats-data");
    const headings = screen.getAllByRole("heading", { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      "Nombre d'applications",
      "Nombre d'acteurs",
      "Nombre de conformités",
      "Nombre d'hébergements",
    ]);
    expect(Array.from(stats.querySelectorAll(".fr-card__desc"), (value) => value.textContent)).toEqual(["50", "9", "7", "8"]);
    expect(stats).not.toHaveTextContent("fin de vie");
    expect(findEndOfLife).not.toHaveBeenCalled();
  });

  it("distingue un zéro d’une valeur indisponible, même si un autre compteur échoue", async () => {
    countActors.mockResolvedValueOnce({ response: { ok: true }, data: 0 });
    countHostings.mockRejectedValueOnce(new Error("Hébergements indisponibles"));
    renderStats();
    await screen.findByTestId("global-stats-data");
    expect(screen.getByTestId("global-stats-item-1")).toHaveTextContent("0");
    expect(screen.getByTestId("global-stats-item-2")).toHaveTextContent("7");
    expect(screen.getByTestId("global-stats-item-3")).toHaveTextContent("Indisponible");
  });

  it("compte les fins de vie avec le filtre API historique pour un utilisateur autorisé", async () => {
    userStore.canListTechnologies = true;
    renderStats();
    expect(await screen.findByText("3")).toBeInTheDocument();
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
    expect(await screen.findByText("2")).toBeInTheDocument();
    expect(findEndOfLife).toHaveBeenCalledTimes(2);
  });

  it.each(["identité", "rôle", "périmètre"])("purge le compteur et ignore la réponse précédente au changement de %s", async (change) => {
    const stale = deferred<ReturnType<typeof response>>();
    const current = deferred<ReturnType<typeof response>>();
    findEndOfLife.mockResolvedValueOnce(response(3)).mockReturnValueOnce(stale.promise).mockReturnValueOnce(current.promise);
    userStore.canListTechnologies = true;
    renderStats();
    await screen.findByText("3");

    userStore.user.id = "intermediate-user";
    if (change === "identité") userStore.user.id = "user-2";
    if (change === "rôle") userStore.user.role = Roles.ADMIN;
    if (change === "périmètre") {
      userStore.user = { ...userStore.user, scopeOrganizationId: "org-2", scopeOrganization: { path: "MI/DNUM" } };
    }

    await waitFor(() => expect(screen.getByTestId("global-stats-item-4")).toHaveTextContent("Chargement…"));
    current.resolve(response(2));
    await screen.findByText("2");
    stale.resolve(response(99));
    await flushPromises();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByTestId("global-stats-data")).not.toHaveTextContent("99");
  });

  it.each([
    ["sans données", () => findEndOfLife.mockResolvedValueOnce({ response: { ok: true } })],
    ["sans total", () => findEndOfLife.mockResolvedValueOnce({ response: { ok: true }, data: {} })],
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

    expect(await screen.findByText("Indisponible")).toBeInTheDocument();
    expect(screen.getByTestId("global-stats-item-0")).toHaveTextContent("50");
    expect(screen.queryByTestId("global-stats-error")).not.toBeInTheDocument();
  });

  it("termine le chargement et conserve les compteurs disponibles après un échec partiel", async () => {
    countApplications.mockRejectedValueOnce(new Error("Service indisponible"));
    countActors.mockResolvedValueOnce({ response: { ok: false } });
    renderStats();
    await screen.findByTestId("global-stats-data");
    expect(screen.queryByTestId("global-stats-loading")).not.toBeInTheDocument();
    expect(screen.getByTestId("global-stats-item-1")).toHaveTextContent("Indisponible");
    expect(screen.getByTestId("global-stats-item-2")).toHaveTextContent("7");
    expect(screen.getByTestId("global-stats-item-3")).toHaveTextContent("8");
  });

  it("ignore une erreur tardive de l'ancien périmètre", async () => {
    const pending = Promise.withResolvers<never>();
    userStore.canListTechnologies = true;
    findEndOfLife.mockReturnValueOnce(pending.promise);
    renderStats();
    await screen.findByTestId("global-stats-data");
    userStore.user.scopeOrganizationId = "org-2";
    await screen.findByText("3");
    pending.reject(new Error("Ancienne requête"));
    await flushPromises();
    expect(screen.getByTestId("global-stats-item-4")).toHaveTextContent("3");
    expect(screen.queryByText("Indisponible")).not.toBeInTheDocument();
  });

  it("ignore une erreur tardive après le retrait des droits", async () => {
    const pending = Promise.withResolvers<never>();
    userStore.canListTechnologies = true;
    findEndOfLife.mockReturnValueOnce(pending.promise);
    renderStats();
    await screen.findByTestId("global-stats-data");
    expect(screen.getByTestId("global-stats-item-4")).toHaveTextContent("Chargement…");
    userStore.canListTechnologies = false;
    pending.reject(new Error("Ancienne requête"));
    await flushPromises();
    expect(screen.queryByTestId("global-stats-item-4")).not.toBeInTheDocument();
    expect(screen.getByTestId("global-stats-data")).not.toHaveTextContent("Indisponible");
  });
});
