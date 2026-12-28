import { createPinia, setActivePinia } from "pinia";
import { useStatisticsStore } from "./statisticsStore";

const { searchMock, api } = vi.hoisted(() => ({
  searchMock: vi.fn(),
  api: {
    applicationControllerCountByMonth: vi.fn(),
    applicationControllerCountByIq: vi.fn(),
    statsControllerGetIqAvgGrouped: vi.fn(),
    complianceControllerCountAllCompliances: vi.fn(),
  },
}));

vi.mock("@/api/index", () => ({
  default: { ...api, applicationControllerSearch: searchMock },
}));

describe("statisticsStore — total des applications", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    searchMock.mockReset();
    searchMock.mockResolvedValue({ response: { ok: true }, data: { total: 2827 } });
  });

  // Non-régression de « X application(s) trouvée(s) sur Y » : sans `iq__isNull`, le
  // DTO de recherche applique iqGte=0/iqLte=100 et écarte les fiches sans IQ, alors
  // que la recherche du catalogue les compte depuis #2563 — d'où un Y inférieur à X.
  it("demande explicitement les fiches sans IQ pour ne pas sous-compter le total", async () => {
    await useStatisticsStore().countApplications();

    expect(searchMock).toHaveBeenCalledWith({ query: { pageSize: 1, iq__isNull: true } });
  });

  it("expose le total renvoyé par l'API", async () => {
    const store = useStatisticsStore();
    await store.countApplications();

    expect(store.totalApplications).toBe(2827);
  });

  it("ne rappelle pas l'API tant que le total est connu, sauf rechargement forcé", async () => {
    const store = useStatisticsStore();
    await store.countApplications();
    await store.countApplications();
    expect(searchMock).toHaveBeenCalledTimes(1);

    await store.countApplications(true);
    expect(searchMock).toHaveBeenCalledTimes(2);
  });

  it("ignore un ancien comptage en vol après invalidation et recharge le total au prochain appel", async () => {
    const store = useStatisticsStore();
    await store.countApplications();
    let resolvePreviousCount!: (response: { response: { ok: true }; data: { total: number } }) => void;
    searchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        resolvePreviousCount = resolve;
      }),
    );
    const previousCount = store.countApplications(true);

    store.invalidateApplicationCount();
    expect(store.totalApplications).toBeNull();
    resolvePreviousCount({ response: { ok: true }, data: { total: 2827 } });
    await previousCount;
    expect(store.totalApplications).toBeNull();

    searchMock.mockResolvedValueOnce({ response: { ok: true }, data: { total: 2826 } });
    await store.countApplications();
    expect(store.totalApplications).toBe(2826);
    expect(searchMock).toHaveBeenCalledTimes(3);
  });

  it("vide les indicateurs et écarte les réponses du périmètre précédent", async () => {
    const store = useStatisticsStore();
    await store.countApplications();
    store.countTechnicalDebtPoints(42);
    api.statsControllerGetIqAvgGrouped.mockResolvedValue({ response: { ok: true }, data: [{ label: "2026", moyenne: 52 }] });
    api.complianceControllerCountAllCompliances.mockResolvedValue({ response: { ok: true }, data: 47 });
    await Promise.all([store.fetchIqStats(), store.countCompliances()]);
    expect(store.totalCompliances).toBe(47);
    expect(store.iqStats).toHaveLength(1);
    const pending = Promise.all([store.fetchIqStats(), store.countCompliances()]);
    store.resetStats();
    await pending;
    expect(store.totalApplications).toBeNull();
    expect(store.technicalDebtPointTotal).toBeNull();
    expect(store.totalCompliances).toBeUndefined();
    expect(store.iqStats).toEqual([]);
    expect(store.isLoading).toBe(false);
  });

  it("laisse le total indisponible quand l'API ne renvoie pas de total", async () => {
    searchMock.mockResolvedValueOnce({ data: undefined });
    const store = useStatisticsStore();
    await store.countApplications();

    expect(store.totalApplications).toBeNull();
  });

  it.each([
    { data: undefined },
    { response: { ok: false }, data: { total: 15 } },
    { response: { ok: true } },
    { response: { ok: true }, data: {} },
    { response: { ok: true }, error: new SyntaxError("JSON invalide"), data: { total: 15 } },
  ])("invalide le précédent total après une réponse inexploitable (%j)", async (result) => {
    const store = useStatisticsStore();
    await store.countApplications();
    searchMock.mockResolvedValueOnce(result);
    await store.countApplications(true);
    expect(store.totalApplications).toBeNull();
  });

  it("conserve un total nul en cache, puis l'invalide en cas d'échec réseau", async () => {
    searchMock.mockResolvedValueOnce({ response: { ok: true }, data: { total: 0 } });
    const store = useStatisticsStore();
    await store.countApplications();
    await store.countApplications();
    expect(store.totalApplications).toBe(0);
    expect(searchMock).toHaveBeenCalledOnce();
    searchMock.mockRejectedValueOnce(new Error("Service inaccessible"));
    await expect(store.countApplications(true)).rejects.toThrow("Service inaccessible");
    expect(store.totalApplications).toBeNull();
  });

  it("ne perd pas le dernier total lorsqu'une requête plus ancienne échoue", async () => {
    const pending = Promise.withResolvers<never>();
    searchMock.mockReturnValueOnce(pending.promise);
    const store = useStatisticsStore();
    const previous = store.countApplications();
    await store.countApplications(true);
    pending.reject(new Error("Requête expirée"));
    await expect(previous).rejects.toThrow("Requête expirée");
    expect(store.totalApplications).toBe(2827);
  });
});

describe("Agrégations des statistiques", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.resetAllMocks();
  });
  const response = { ok: true };
  const failed = { response: { ok: false, status: 500 } };
  const data = [{ count: 17 }];

  it.each([
    { name: "mois", apiCall: api.applicationControllerCountByMonth, read: () => useStatisticsStore().countApplicationsByMonth() },
    { name: "IQ", apiCall: api.applicationControllerCountByIq, read: () => useStatisticsStore().countApplicationsByIq() },
  ])("accepte uniquement le comptage complet par $name", async ({ name, apiCall, read }) => {
    apiCall.mockResolvedValueOnce(failed).mockResolvedValueOnce({ response }).mockResolvedValueOnce({ response, data });
    await expect(read()).rejects.toThrow(name);
    await expect(read()).rejects.toThrow(name);
    await expect(read()).resolves.toEqual(data);
  });

  it("distingue les compteurs d'obsolescence et de conformité", async () => {
    api.complianceControllerCountAllCompliances
      .mockResolvedValueOnce({ response, data: 15 })
      .mockResolvedValueOnce(failed)
      .mockResolvedValueOnce({ response, data: 0 })
      .mockResolvedValueOnce({ response });
    const store = useStatisticsStore();
    store.countTechnicalDebtPoints(7);
    await expect(store.countCompliances()).resolves.toBe(15);
    await expect(store.countCompliances()).rejects.toThrow("conformités");
    expect(store.totalCompliances).toBe(15);
    await expect(store.countCompliances()).resolves.toBe(0);
    await expect(store.countCompliances()).resolves.toBeUndefined();
    expect(store.totalCompliances).toBeUndefined();
    expect(store.technicalDebtPointTotal).toBe(7);
  });

  it.each([failed, { response }, { response, data: {} }])("retire l'erreur IQ au rechargement réussi (%j)", async (result) => {
    api.statsControllerGetIqAvgGrouped.mockResolvedValueOnce(result).mockResolvedValueOnce({ response, data });
    const store = useStatisticsStore();
    await expect(store.fetchIqStats()).rejects.toThrow(/stats IQ/);
    expect(store.error).toContain("statistiques IQ");
    expect(store.isLoading).toBe(false);
    await store.fetchIqStats("2026-01-01", "2026-01-10", "day");
    expect(api.statsControllerGetIqAvgGrouped).toHaveBeenLastCalledWith({
      query: { from: "2026-01-01", to: "2026-01-10", groupBy: "day" },
    });
    expect(store.error).toBeNull();
    expect(store.iqStats).toEqual(data);
  });

  it("ignore les réponses et erreurs d'une ancienne plage de dates", async () => {
    const store = useStatisticsStore();
    api.statsControllerGetIqAvgGrouped
      .mockRejectedValueOnce(new Error("ancienne période"))
      .mockResolvedValueOnce({ response, data: [] })
      .mockResolvedValueOnce({ response, data });
    await Promise.all([store.fetchIqStats("2025-01-01"), store.fetchIqStats("2025-12-01"), store.fetchIqStats("2026-01-01")]);
    expect(store.error).toBeNull();
    expect(store.iqStats).toEqual(data);
  });
});
