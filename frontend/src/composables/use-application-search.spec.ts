import { effectScope, nextTick } from "vue";
import { Permission, Roles, type UserWithPermissions } from "@/client/types.gen";

const { countApplications, invalidateApplicationCount, debtPoints, searchMock, replaceMock, routeMock, countTechnicalDebtPoints } =
  vi.hoisted(() => ({
    countApplications: vi.fn().mockResolvedValue(0),
    invalidateApplicationCount: vi.fn(),
    debtPoints: vi.fn(),
    searchMock: vi.fn(),
    replaceMock: vi.fn(),
    routeMock: { query: {} as Record<string, string | (string | null)[]> },
    countTechnicalDebtPoints: vi.fn(),
  }));
const userStore = await vi.hoisted(async () => {
  const { reactive } = await import("vue");
  return reactive({ hasApplicationAccess: true, user: undefined as Partial<UserWithPermissions> | undefined });
});
vi.mock("@/api/index.js", () => ({
  default: { applicationControllerSearch: searchMock, technicalDebtControllerGetTechnicalDebtPoints: debtPoints },
}));
vi.mock("vue-router", () => ({ useRoute: () => routeMock, useRouter: () => ({ replace: replaceMock }) }));
vi.mock("@/stores/statisticsStore", () => ({
  useStatisticsStore: () => ({ countApplications, invalidateApplicationCount, countTechnicalDebtPoints }),
}));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => userStore }));

function searchResponse(id = "application-tech-privee") {
  const application = { id, label: "Application trouvée par sa technologie" };
  return {
    response: { ok: true },
    data: { results: [application], total: 1, technicalDebtPoints: [application], averageIq: 75 },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("useApplicationSearch — debounce partagé", () => {
  let scope: ReturnType<typeof effectScope>;
  let useApplicationSearch: typeof import("./use-application-search").useApplicationSearch;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    routeMock.query = {};
    userStore.hasApplicationAccess = true;
    userStore.user = {
      id: "reader",
      email: "reader@example.test",
      role: Roles.READER,
      permissions: [Permission.APP_READ, Permission.TECHNOLOGY_READ],
      additionalPermissions: [Permission.DATA_EXPORT, Permission.BETA_FEATURES],
      scopeOrganizationId: null,
    };
    countTechnicalDebtPoints.mockReset();
    invalidateApplicationCount.mockReset();
    scope = effectScope();
    ({ useApplicationSearch } = await import("./use-application-search"));
    searchMock.mockReset().mockResolvedValue({
      response: { ok: true },
      data: { results: [], total: 0, technicalDebtPoints: [], averageIq: 0 },
    });
    replaceMock.mockReset();
  });

  afterEach(() => {
    scope.stop();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("ignore pagination et tri mais conserve la sélection vide et la recherche après rechargement", () => {
    routeMock.query = { page: "2", pageSize: "30", order: "desc", sortBy: "label", search: "Atlas" };
    const search = scope.run(() => useApplicationSearch())!;
    expect(search.hasActiveFilters()).toBe(true);
    search.setFilter({ search: "" });
    expect(search.hasActiveFilters()).toBe(false);
    search.setFilter({ currentStatus__in: [] });
    expect(search.hasActiveFilters()).toBe(true);
    search.resetFilters();
    expect(search.hasActiveFilters()).toBe(false);
  });

  it("désactive Mes applications en conservant la recherche, le statut et le tri dans l’URL et la requête", async () => {
    const criteria = { q: "Atlas", currentStatus__in: "in_production", order: "desc" };
    routeMock.query = { ...criteria, myApplications: "true", page: "2" };
    const search = scope.run(useApplicationSearch)!;
    expect(search.filters.value.myApplications).toBe(true);
    search.setFilter({ myApplications: undefined, page: 0 });
    await nextTick();
    expect(replaceMock).toHaveBeenLastCalledWith({ query: criteria });
    const { query } = searchMock.mock.calls[0][0];
    expect(query).toMatchObject({ ...criteria, currentStatus__in: ["in_production"], page: 0 });
    expect(query).not.toHaveProperty("myApplications");
  });

  it("conserve le millésime par défaut et le périmètre imposé de Time", () => {
    const search = scope.run(() => useApplicationSearch())!;
    search.setFilter({ millesime: 2026, myApplications: true });
    expect(search.hasActiveFilters(2026, true)).toBe(false);
    expect(search.hasActiveFilters(2025, true)).toBe(true);
    expect(search.hasActiveFilters(2026, false)).toBe(true);
    search.resetFilters({ ...search.TIME_DEFAULT_FILTERS, millesime: 2026, myApplications: true });
    expect(search.hasActiveFilters(2026, true)).toBe(false);
    expect(replaceMock).toHaveBeenLastCalledWith({ query: { myApplications: "true" } });
  });

  it("restaure, partage et réinitialise les filtres d’homologation", () => {
    routeMock.query = {
      homologationStatus: "dispensee",
      homologationDateMode: "range",
      homologationDateFrom: "2026-11-09",
      homologationDateTo: "2026-11-10",
    };
    const search = scope.run(() => useApplicationSearch())!;
    expect(search.filters.value).toMatchObject(routeMock.query);
    search.setFilter({ page: 0 });
    expect(replaceMock).toHaveBeenLastCalledWith({ query: routeMock.query });
    search.resetFilters();
    expect(search.filters.value.homologationStatus).toBeUndefined();
    expect(search.filters.value.homologationDateMode).toBeUndefined();
    expect(search.filters.value.homologationDateFrom).toBeUndefined();
    expect(search.filters.value.homologationDateTo).toBeUndefined();
    expect(replaceMock).toHaveBeenLastCalledWith({ query: {} });
  });

  it("restaure une recherche complète, la combine au nom et garde la sélection paginée dans le lien", async () => {
    routeMock.query = { q: "navettes bleues", page: "2", pageSize: "5" };
    const catalogue = scope.run(() => useApplicationSearch())!;
    expect(catalogue.filters.value).toMatchObject({ q: "navettes bleues", page: 2, pageSize: 5 });
    catalogue.setFilter({ search: "portail", page: 0 });
    await vi.advanceTimersByTimeAsync(300);
    expect(searchMock).toHaveBeenCalledOnce();
    expect(searchMock.mock.calls[0][0].query).toMatchObject({ q: "navettes bleues", search: "portail", page: 0, pageSize: 5 });
    expect(searchMock.mock.calls[0][0].query).not.toHaveProperty("qPrefix");
    expect(replaceMock).toHaveBeenLastCalledWith({ query: { q: "navettes bleues", search: "portail", pageSize: "5" } });
    catalogue.setFilter({ q: undefined });
    expect(replaceMock).toHaveBeenLastCalledWith({ query: { search: "portail", pageSize: "5" } });
    catalogue.resetFilters();
    expect(catalogue.filters.value.q).toBeUndefined();
  });

  it("regroupe la saisie de deux composants pendant 300 ms", async () => {
    const [first, second] = scope.run(() => [useApplicationSearch(), useApplicationSearch()])!;
    const response = deferred<ReturnType<typeof searchResponse>>();
    searchMock.mockReturnValueOnce(response.promise);
    first.setFilter({ search: "ref" });
    expect(first.isSearchPending.value).toBe(true);
    expect(second.isSearchPending.value).toBe(true);
    expect(first.isLoading.value).toBe(false);
    await nextTick();
    await vi.advanceTimersByTimeAsync(200);
    second.setFilter({ label: "refapp" });
    await nextTick();
    await vi.advanceTimersByTimeAsync(299);
    expect(searchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(searchMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ query: expect.objectContaining({ search: "ref", label: "refapp" }) }),
    );
    expect(first.isSearchPending.value).toBe(false);
    expect(first.isLoading.value).toBe(true);
    response.resolve(searchResponse());
    await vi.advanceTimersByTimeAsync(0);
    expect(first.isLoading.value).toBe(false);
  });

  it("relit le lien au retour dans le catalogue sans écraser un filtre en cours de saisie", () => {
    routeMock.query = { label: "ancien" };
    const first = scope.run(() => useApplicationSearch({ syncFromRoute: true }))!;
    expect(first.filters.value.label).toBe("ancien");
    scope.stop();
    scope = effectScope();
    routeMock.query = { label: "nouveau" };
    const page = scope.run(() => useApplicationSearch({ syncFromRoute: true }))!;
    expect(page.filters.value.label).toBe("nouveau");
    page.setFilter({ label: "en cours" });
    const child = scope.run(() => useApplicationSearch())!;
    expect(child.filters.value.label).toBe("en cours");
  });

  it("une pagination lance une recherche unique et annule la saisie en attente", async () => {
    const search = scope.run(() => useApplicationSearch())!;
    search.setFilter({ search: "refapp" });
    await nextTick();
    await vi.advanceTimersByTimeAsync(100);
    search.setFilter({ page: 2 });
    search.setOrder(false);
    await nextTick();
    expect(searchMock).toHaveBeenCalledTimes(1);
    expect(searchMock).toHaveBeenCalledWith(expect.objectContaining({ query: expect.objectContaining({ page: 2, order: "desc" }) }));
    await vi.advanceTimersByTimeAsync(300);
    expect(searchMock).toHaveBeenCalledTimes(1);
  });

  it("conserve la page demandée lorsque seule la pagination change, avec des filtres de statut et de relation actifs", async () => {
    routeMock.query = {
      page: "3",
      search: "refapp",
      currentStatus__in: "in_production",
      relationAppId: "reference-application",
      is_part_of: "INCLUDE",
    };
    const search = scope.run(() => useApplicationSearch())!;
    search.page.value = 2;
    await nextTick();
    expect(search.filters.value.page).toBe(2);
    expect(searchMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        query: expect.objectContaining({
          page: 2,
          search: "refapp",
          currentStatus__in: ["in_production"],
          relationAppId: "reference-application",
          is_part_of: "INCLUDE",
        }),
      }),
    );
    expect(replaceMock).toHaveBeenCalledExactlyOnceWith({
      query: expect.objectContaining({
        page: "2",
        search: "refapp",
        currentStatus__in: "in_production",
        relationAppId: "reference-application",
        is_part_of: "INCLUDE",
      }),
    });
  });

  it("la réinitialisation remplace la recherche différée", async () => {
    const search = scope.run(() => useApplicationSearch())!;
    search.setFilter({ search: "à effacer" });
    await nextTick();
    search.resetFilters();
    await nextTick();
    expect(searchMock).toHaveBeenCalledTimes(1);
    expect(searchMock.mock.calls[0][0].query.search).toBeUndefined();
    await vi.advanceTimersByTimeAsync(300);
    expect(searchMock).toHaveBeenCalledTimes(1);
  });

  it("écrit une sélection vide de statuts dans l’URL sans changer les statuts par défaut", async () => {
    const search = scope.run(() => useApplicationSearch())!;
    expect(search.filters.value.currentStatus__in).toEqual(search.DEFAULT_FILTERS.currentStatus__in);
    expect(search.filtersToQuery(search.filters.value)).not.toHaveProperty("currentStatus__in");

    search.setFilter({ currentStatus__in: undefined, currentStatus__isNull: true });
    await nextTick();
    expect(replaceMock).toHaveBeenCalledExactlyOnceWith({ query: { currentStatus__in: "" } });
    expect(search.filtersToQuery(search.filters.value)).toEqual({ currentStatus__in: "" });
  });

  it("rouvre une recherche limitée aux applications sans statut", async () => {
    routeMock.query = { currentStatus__in: "" };
    const search = scope.run(() => useApplicationSearch())!;
    expect(search.filters.value.currentStatus__in).toBeUndefined();
    expect(search.filters.value.currentStatus__isNull).toBe(true);
    await search.searchApplications();
    expect(searchMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ query: expect.objectContaining({ currentStatus__isNull: true }) }),
    );
    expect(searchMock.mock.calls[0][0].query).not.toHaveProperty("currentStatus__in");
  });

  it.each(["eol", "eol-soon", "eoas-passed"] as const)("rétablit le filtre technologies %s depuis l'URL", async (status) => {
    routeMock.query = { technologyEolStatus: status };
    const search = scope.run(() => useApplicationSearch())!;
    expect(search.filters.value.technologyEolStatus).toBe(status);
    await search.searchApplications();
    expect(searchMock).toHaveBeenCalledWith(expect.objectContaining({ query: expect.objectContaining({ technologyEolStatus: status }) }));
  });

  it("envoie immédiatement le filtre technologies et le conserve dans l'URL", async () => {
    const search = scope.run(() => useApplicationSearch())!;
    search.setFilter({ technologyEolStatus: "eol", page: 0 });
    await nextTick();
    expect(replaceMock).toHaveBeenCalledWith({ query: { technologyEolStatus: "eol" } });
    expect(searchMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ query: expect.objectContaining({ technologyEolStatus: "eol" }) }),
    );
  });

  it.each([401, 403])("efface les résultats refusés sans attendre la mise à jour du profil (HTTP %i)", async (status) => {
    routeMock.query = { technologyEolStatus: "eol" };
    userStore.user!.additionalPermissions = [Permission.TECHNOLOGY_LIST];
    const search = scope.run(useApplicationSearch)!;
    searchMock.mockResolvedValueOnce(searchResponse()).mockResolvedValueOnce({ response: { ok: false, status } });
    await search.searchApplications();
    expect(search.results.value).toHaveLength(1);
    expect(countTechnicalDebtPoints).toHaveBeenLastCalledWith(1);

    await expect(search.searchApplications()).rejects.toThrow("Erreur lors de la recherche d'applications");

    expect(search.results.value).toEqual([]);
    expect(search.technicalDebtPoints.value).toEqual([]);
    expect(search.total.value).toBe(0);
    expect(search.averageIq.value).toBe(0);
    expect(countTechnicalDebtPoints).toHaveBeenLastCalledWith(0);
    expect(search.filters.value.technologyEolStatus).toBe("eol");
    expect(search.error.value).toBeTruthy();
    expect(search.isLoading.value).toBe(false);
  });

  it.each([true, false])("conserve le catalogue si une autre recherche est refusée (stockée = %s)", async (store) => {
    const search = scope.run(useApplicationSearch)!;
    const pending = deferred<{ response: { ok: boolean; status: number } }>();
    searchMock.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(searchResponse("courante"));
    const previous = search.searchApplications(store ? { technologyEolStatus: "eol" } : { qPrefix: "tech" }, store);
    await search.searchApplications();
    pending.resolve({ response: { ok: false, status: 403 } });
    await expect(previous).rejects.toThrow("Erreur lors de la recherche d'applications");
    expect(search.results.value[0].id).toBe("courante");
    expect(countTechnicalDebtPoints).toHaveBeenLastCalledWith(1);
    expect(search.error.value).toBeNull();
  });

  it("retire le filtre technologies de l'URL et de l'API lors de la réinitialisation", async () => {
    routeMock.query = { technologyEolStatus: "eol" };
    const search = scope.run(() => useApplicationSearch())!;
    search.resetFilters();
    await nextTick();
    expect(search.filters.value.technologyEolStatus).toBeUndefined();
    expect(replaceMock).toHaveBeenCalledWith({ query: {} });
    expect(searchMock.mock.calls[0][0].query).not.toHaveProperty("technologyEolStatus");
  });

  it("omet le filtre technologies quand « Tous les statuts » est sélectionné", async () => {
    routeMock.query = { technologyEolStatus: "eol" };
    const search = scope.run(() => useApplicationSearch())!;
    search.setFilter({ technologyEolStatus: undefined, page: 0 });
    await nextTick();
    expect(replaceMock).toHaveBeenCalledWith({ query: {} });
    expect(searchMock.mock.calls[0][0].query).not.toHaveProperty("technologyEolStatus");
  });

  it("ignore un statut technologies invalide dans l'URL", () => {
    routeMock.query = { technologyEolStatus: "all" };
    const search = scope.run(() => useApplicationSearch())!;
    expect(search.filters.value.technologyEolStatus).toBeUndefined();
  });

  it.each([
    [
      "identité",
      () => {
        userStore.user!.id = "other-reader";
      },
    ],
    [
      "rôle",
      () => {
        userStore.user!.role = Roles.VISITOR;
      },
    ],
    [
      "périmètre",
      () => {
        userStore.user!.scopeOrganizationId = "restricted-scope";
      },
    ],
    [
      "permission",
      () => {
        userStore.user!.permissions = [Permission.APP_READ];
      },
    ],
    [
      "déconnexion",
      () => {
        userStore.hasApplicationAccess = false;
      },
    ],
  ] as const)("retire les résultats et les comptes dès un changement de %s sans perdre les filtres", async (_name, changeAccess) => {
    routeMock.query = { search: "technologie privée", page: "2" };
    const [search, second] = scope.run(() => [useApplicationSearch(), useApplicationSearch()])!;
    searchMock.mockResolvedValueOnce(searchResponse());
    await search.searchApplications();
    expect(search.total.value).toBe(1);
    const filters = { ...search.filters.value };

    changeAccess();

    expect(invalidateApplicationCount).toHaveBeenCalledTimes(1);
    expect(search.results.value).toEqual([]);
    expect(second.results.value).toEqual([]);
    expect(search.technicalDebtPoints.value).toEqual([]);
    expect(search.total.value).toBe(0);
    expect(search.averageIq.value).toBe(0);
    expect(countTechnicalDebtPoints).toHaveBeenLastCalledWith(0);
    expect(search.filters.value).toEqual(filters);
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("isole les erreurs des suggestions de celles du tableau", async () => {
    const catalogue = scope.run(() => useApplicationSearch())!;
    searchMock.mockRejectedValueOnce(new Error("Indisponible"));
    await expect(catalogue.searchApplications()).rejects.toThrow("Indisponible");
    const tableError = catalogue.error.value;
    expect(tableError).toBeTruthy();
    const stale = deferred<ReturnType<typeof searchResponse>>();
    searchMock.mockReturnValueOnce(stale.promise);
    const suggestions = catalogue.searchApplications({ qPrefix: "nav" }, false, false);
    expect(catalogue.error.value).toBe(tableError);
    await catalogue.searchApplications({ q: "navettes" });
    stale.resolve({ ...searchResponse(), response: { ok: false } });
    await expect(suggestions).rejects.toThrow("Erreur lors de la recherche d'applications");
    expect(catalogue.error.value).toBeNull();
  });

  it.each([true, false])("rejette la réponse de l'ancien contexte, recherche stockée = %s", async (store) => {
    const search = scope.run(() => useApplicationSearch())!;
    const stale = deferred<ReturnType<typeof searchResponse>>();
    searchMock.mockReturnValueOnce(stale.promise);
    const previousSearch = search.searchApplications({ qPrefix: "technologie" }, store, false);
    const rejection = expect(previousSearch).rejects.toThrow("Le contexte d'accès à la recherche a changé.");

    userStore.user!.permissions = [Permission.APP_READ];
    searchMock.mockResolvedValueOnce(searchResponse("application-publique"));
    await search.searchApplications();
    stale.resolve(searchResponse());
    await rejection;

    expect(search.results.value.map(({ id }) => id)).toEqual(["application-publique"]);
    expect(search.total.value).toBe(1);
    expect(search.error.value).toBeNull();
    expect(search.isLoading.value).toBe(false);
  });

  it("invalide le retrait d'une permission explicite même si elle figure aussi dans les permissions du rôle", async () => {
    userStore.user!.additionalPermissions = [Permission.TECHNOLOGY_READ];
    const search = scope.run(() => useApplicationSearch())!;
    searchMock.mockResolvedValueOnce(searchResponse());
    await search.searchApplications();

    userStore.user!.additionalPermissions = [];

    expect(search.results.value).toEqual([]);
    expect(search.total.value).toBe(0);
  });

  it("annule la recherche différée lors du retrait des droits et conserve le texte saisi", async () => {
    const search = scope.run(() => useApplicationSearch())!;
    search.setFilter({ search: "technologie" });
    await nextTick();
    await vi.advanceTimersByTimeAsync(100);

    userStore.user!.permissions = [Permission.APP_READ];
    expect(search.isSearchPending.value).toBe(false);
    await vi.advanceTimersByTimeAsync(300);

    expect(searchMock).not.toHaveBeenCalled();
    expect(search.filters.value.search).toBe("technologie");
  });

  it("conserve les résultats et la réponse en cours quand le renouvellement ne change pas les droits", async () => {
    routeMock.query = { search: "technologie" };
    const search = scope.run(() => useApplicationSearch())!;
    searchMock.mockResolvedValueOnce(searchResponse());
    await search.searchApplications();
    const results = search.results.value;
    const pending = deferred<ReturnType<typeof searchResponse>>();
    searchMock.mockReturnValueOnce(pending.promise);
    const currentSearch = search.searchApplications();

    userStore.user = {
      ...userStore.user,
      permissions: [...userStore.user!.permissions!].reverse(),
      additionalPermissions: [...userStore.user!.additionalPermissions!].reverse(),
      emailNotificationsEnabled: true,
    };

    expect(search.results.value).toBe(results);
    expect(search.total.value).toBe(1);
    expect(search.filters.value.search).toBe("technologie");
    pending.resolve(searchResponse("résultat-actualisé"));
    await expect(currentSearch).resolves.toMatchObject({ results: [{ id: "résultat-actualisé" }] });
    expect(search.results.value[0].id).toBe("résultat-actualisé");
  });

  it("interprète un lien contenant plusieurs valeurs, des filtres vides et une page invalide", () => {
    routeMock.query = {
      label: ["premier", "second"],
      link: [null],
      tag: [" ", null, ","],
      page: "sans-numéro",
      subscribersEmail: "true",
      myApplications: "false",
    };
    const search = scope.run(useApplicationSearch)!;
    expect(search.filters.value).toMatchObject({
      label: "premier",
      link: undefined,
      tag: [],
      page: 0,
      subscribersEmail: true,
      myApplications: false,
    });
  });

  it("permet le tri et la pagination même si l'URL ne peut pas être synchronisée", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      replaceMock.mockRejectedValueOnce(new Error("route en cours de changement"));
      const search = scope.run(useApplicationSearch)!;
      search.pageSize.value = 30;
      search.page.value = 2;
      search.setOrder(false);
      expect(search.page.value).toBe(2);
      expect(search.pageSize.value).toBe(30);
      expect(search.filters.value.order).toBe("desc");
      await vi.advanceTimersByTimeAsync(310);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("synchroniser"));
      expect(searchMock).toHaveBeenLastCalledWith({ query: expect.objectContaining({ page: 2, pageSize: 30, order: "desc" }) });
      search.setOrder(true);
      expect(search.filters.value.order).toBe("asc");
    } finally {
      warn.mockRestore();
    }
  });

  it("réinitialise les filtres et relance la recherche même si la navigation est refusée", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      routeMock.query = { search: "Atlas", page: "3" };
      const search = scope.run(useApplicationSearch)!;
      replaceMock.mockRejectedValueOnce(new Error("navigation refusée"));
      search.resetFilters();
      await vi.advanceTimersByTimeAsync(0);
      expect(replaceMock).toHaveBeenCalledExactlyOnceWith({ query: {} });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("synchroniser"));
      expect(search.filters.value).toMatchObject({ page: 0, search: undefined });
      expect(searchMock).toHaveBeenCalledOnce();
    } finally {
      warn.mockRestore();
    }
  });

  it("conserve les fiches si le total secondaire échoue et neutralise les indicateurs absents", async () => {
    countApplications.mockRejectedValueOnce(new Error("compteur indisponible"));
    const search = scope.run(useApplicationSearch)!;
    searchMock.mockResolvedValueOnce({ response: { ok: true }, data: { results: [{ id: "fiche" }], total: 1, averageIq: NaN } });
    await search.searchApplications();
    expect(search.results.value).toEqual([{ id: "fiche" }]);
    expect(search.technicalDebtPoints.value).toEqual([]);
    expect(search.averageIq.value).toBe(0);
    expect(countTechnicalDebtPoints).toHaveBeenCalledWith(0);
  });

  it.each([true, false])("publie une erreur de recherche différée sans données (HTTP ok=%s)", async (ok) => {
    const search = scope.run(useApplicationSearch)!;
    searchMock.mockResolvedValueOnce({ response: { ok } });
    search.setFilter({ label: "aucune" });
    await vi.advanceTimersByTimeAsync(350);
    expect(search.error.value).toBe("Erreur inconnue");
    expect(search.isLoading.value).toBe(false);
  });

  it("charge tous les points de dette indépendamment de la page courante", async () => {
    const search = scope.run(useApplicationSearch)!;
    const data = [{ id: "point" }];
    debtPoints.mockResolvedValueOnce({ data }).mockResolvedValueOnce({});
    await expect(search.fetchTechnicalDebtPoints({ page: 3, pageSize: 15, label: "Paie" })).resolves.toEqual(data);
    const options = debtPoints.mock.calls[0][0];
    expect(options.query).toMatchObject({ label: "Paie" });
    expect(options.query).not.toHaveProperty("page");
    expect(options.query).not.toHaveProperty("pageSize");
    expect(options.throwOnError).toBe(true);
    await expect(search.fetchTechnicalDebtPoints()).resolves.toEqual([]);
  });

  it("ne remplace pas les résultats par les suggestions du bandeau", async () => {
    const search = scope.run(useApplicationSearch)!;
    searchMock.mockResolvedValueOnce(searchResponse("catalogue")).mockResolvedValueOnce(searchResponse("suggestion"));
    await search.searchApplications();
    const suggestions = await search.searchApplications({ label: "mot" }, false, false);
    expect(suggestions.results[0].id).toBe("suggestion");
    expect(search.results.value[0].id).toBe("catalogue");
  });

  it("écarte un succès tardif pour un ancien filtre", async () => {
    const search = scope.run(useApplicationSearch)!;
    countTechnicalDebtPoints.mockClear();
    const pending = deferred<ReturnType<typeof searchResponse>>();
    searchMock.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(searchResponse("courant"));
    const first = search.searchApplications();
    await search.searchApplications();
    pending.resolve(searchResponse("ancienne"));
    await first;
    expect(search.results.value[0].id).toBe("courant");
    expect(countTechnicalDebtPoints).toHaveBeenCalledOnce();
  });

  it("aligne le compteur TIME sur les points du millésime demandé, pas sur le nombre total de fiches", async () => {
    const search = scope.run(() => useApplicationSearch())!;
    const common = { id: "common", label: "Application commune" };
    const historical = { id: "historical", label: "Évaluée uniquement en 2025" };
    const incomplete = { id: "incomplete", label: "Évaluation incomplète" };
    const points2025 = [
      { ...common, technicalDebtInfo: { technicalMaturity: 1, businessMaturity: 5, costContainment: 1 } },
      { ...historical, technicalDebtInfo: { technicalMaturity: 4, businessMaturity: 4, costContainment: 2 } },
    ];
    const points2026 = [{ ...common, technicalDebtInfo: { technicalMaturity: 5, businessMaturity: 1, costContainment: 5 } }];

    for (const millesime of [2025, 2026, 2025]) {
      const technicalDebtPoints = millesime === 2025 ? points2025 : points2026;
      searchMock.mockResolvedValueOnce({
        response: { ok: true },
        data: { results: [common, historical, incomplete], total: 3, technicalDebtPoints, averageIq: 75 },
      });
      await search.searchApplications({ millesime, pageSize: 0 });
      expect(searchMock).toHaveBeenLastCalledWith(expect.objectContaining({ query: expect.objectContaining({ millesime, pageSize: 0 }) }));
      expect(search.total.value).toBe(3);
      expect(search.technicalDebtPoints.value).toEqual(technicalDebtPoints);
      expect(countTechnicalDebtPoints).toHaveBeenLastCalledWith(millesime === 2025 ? 2 : 1);
    }
  });
});
