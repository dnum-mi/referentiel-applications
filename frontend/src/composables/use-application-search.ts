import { backendErrorMessage } from "@/utils/api-error";
import { isApiSuccess } from "@/api/api-result";
import type { LocationQuery, LocationQueryValue } from "vue-router";
import type {
  ApplicationControllerSearchData,
  ApplicationSearchItemDto,
  TechnicalDebtControllerGetTechnicalDebtPointsResponses,
} from "@/client/types.gen";
import type { Ref } from "vue";
import { computed, ref, shallowRef, watch } from "vue";
import { watchDebounced } from "@vueuse/core";
import { useRoute, useRouter } from "vue-router";
import { routeNames } from "@/router/route-names";
import api from "@/api/index.js";
import { APPLICATION_STATUSES } from "@/constants/dictionary";
import { NEUTRAL_RELATION_FILTERS } from "@/types/relation-type-filter";
import { useStatisticsStore } from "@/stores/statisticsStore";
import { useSearchAccessContext } from "./use-search-access-context";

export type TechnicalDebtPoint = TechnicalDebtControllerGetTechnicalDebtPointsResponses[200][number];

export type Filters = NonNullable<ApplicationControllerSearchData["query"]>;

export const DEFAULT_FILTERS: Filters = {
  label: undefined,
  tag: [],
  link: undefined,
  priorityRestart: undefined,
  // Tous les statuts sauf « supprimée » — dérivé de l'enum généré pour qu'un
  // nouveau statut apparaisse automatiquement dans la recherche par défaut (#2246).
  currentStatus__in: APPLICATION_STATUSES.filter((status) => status !== "deleted"),
  currentStatus__isNull: true,
  subscribersEmail: false,
  myApplications: false,
  homologationStatus: undefined,
  homologationDateMode: undefined,
  homologationDateFrom: undefined,
  homologationDateTo: undefined,
  compliancePresent__in: undefined,
  complianceAbsent__in: undefined,
  complianceUnset__in: undefined,
  page: 0,
  pageSize: 15,
  sortBy: "label",
  order: "asc",
  hostingSite: undefined,
  hostingPlatform: undefined,
  hostingProvider: undefined,
  hostingBuilding: undefined,
  hostingRoom: undefined,
  organization: undefined,
  actorType: undefined,
  actorEmail: undefined,
  iqGte: 0,
  iqLte: 100,
  iq__isNull: true,
  q: undefined,
  search: undefined,
  missingMoa: undefined,
  missingMoe: undefined,
  missingHosting: undefined,
  technologyEolStatus: undefined,
  ...NEUTRAL_RELATION_FILTERS,
  relationAppId: undefined,
  businessDivisionId: [],
  dataSourceName: undefined,
  millesime: undefined,
};

// Le diagramme Time affiche l'ensemble des points de dette technique (pas de
// pagination) : la même liste de filtres que les applications, en ne
// surchargeant que ce qui diffère.
const TIME_DEFAULT_FILTERS: Filters = {
  ...DEFAULT_FILTERS,
  pageSize: 0,
};

// Shared state across components (singleton pattern)
const results = ref<ApplicationSearchItemDto[]>([]);
const technicalDebtPoints = ref<ApplicationSearchItemDto[]>([]);
const total = ref(0);
const averageIq = ref<number>(0);
const isLoading = ref(false);
const error = ref<string | null>(null);

// `filters` doit aussi être partagé : chaque composant de filtre (StatusFilter,
// QualityFilter, …) appelle son propre `useApplicationSearch()`, et un `ref`
// recréé à chaque appel donnait à chacun sa propre copie des filtres. Au moindre
// changement, `setFilter` réécrivait l'intégralité de la query d'URL depuis SA
// copie — potentiellement périmée vis-à-vis d'un changement fait entre-temps par
// un autre filtre — écrasant ce changement. D'où des cases à cocher qui semblaient
// nécessiter deux clics pour « prendre ». Initialisé au premier appel (a besoin de
// `route`, disponible uniquement depuis un composant), puis réutilisé tel quel.
let sharedFilters: Ref<Filters> | undefined;

// Filtres saisis au clavier (texte, curseurs) : la recherche est débouncée pour
// ne pas interroger l'API à chaque frappe. Les autres filtres (cases à cocher,
// tri, pagination) déclenchent une recherche immédiate, sans latence perçue.
const DEBOUNCED_FILTER_KEYS = new Set<string>([
  "search",
  "label",
  "link",
  "hostingSite",
  "hostingPlatform",
  "hostingProvider",
  "hostingBuilding",
  "hostingRoom",
  "organization",
  "actorEmail",
  "dataSourceName",
  "iqGte",
  "iqLte",
]);

// Une seule attente VueUse pour toutes les instances. Le watch regroupe les
// changements d'un même tick, y compris ceux dont le délai est nul.
const pendingSearch = shallowRef<{ run: () => Promise<unknown>; delay: number }>();
const isSearchPending = computed(() => pendingSearch.value !== undefined);
watchDebounced(
  pendingSearch,
  (search) => {
    if (!search || search !== pendingSearch.value) return;
    pendingSearch.value = undefined;
    // Les erreurs sont déjà capturées dans `error` par searchApplications.
    search.run().catch(() => {});
  },
  { debounce: () => pendingSearch.value?.delay ?? 0 },
);

// Identifiant de la dernière recherche « stockée » partie sur le réseau : une
// réponse dépassée par une requête plus récente ne doit pas écraser l'état.
let latestStoredSearchId = 0;
let currentAccessContext: string | undefined;
let accessGeneration = 0;

function clearSearchResults() {
  results.value = [];
  technicalDebtPoints.value = [];
  total.value = 0;
  averageIq.value = 0;
  useStatisticsStore().countTechnicalDebtPoints(0);
}

function invalidateSearchAccess(context: string) {
  // Le composable est partagé entre la page, ses filtres et les suggestions : une seule
  // invalidation par contexte, même lorsque plusieurs instances l'observent.
  if (context === currentAccessContext) return;
  if (currentAccessContext !== undefined) useStatisticsStore().invalidateApplicationCount();
  currentAccessContext = context;
  accessGeneration++;
  latestStoredSearchId++;
  pendingSearch.value = undefined;
  clearSearchResults();
  error.value = null;
  isLoading.value = false;
}

type QueryParam = LocationQueryValue | LocationQueryValue[];

function parseQueryParam(value: QueryParam): string | undefined {
  if (Array.isArray(value)) return value[0] ?? undefined;
  return value ?? undefined;
}

function parseQueryParamsEnum<const T extends string>(value: QueryParam): T | undefined {
  return parseQueryParam(value) as T | undefined;
}

function parseQueryParamBoolean(value: QueryParam): boolean | undefined {
  const str = parseQueryParam(value);
  if (str === "true") return true;
  if (str === "false") return false;
  return undefined;
}

function parseQueryParamNumber(value: QueryParam): number | undefined {
  const str = parseQueryParam(value);
  if (!str) return undefined;
  const num = Number.parseInt(str, 10);
  return Number.isNaN(num) ? undefined : num;
}

function parseQueryParamArray(value: QueryParam): string[] | undefined {
  if (!value) return undefined;
  const arr = Array.isArray(value) ? value : [value];
  const filtered = arr.filter((v): v is string => v !== null);
  const normalized = filtered
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter(Boolean);

  return normalized.length > 0 ? normalized : undefined;
}

function sortAsStrings(values: readonly unknown[]): string[] {
  return values
    .map(String)
    .slice()
    .sort((a, b) => a.localeCompare(b));
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

function filtersToQuery(filters: Filters): Record<string, string> {
  const query: Record<string, string> = {};
  // Une sélection vide doit être distinguée des statuts par défaut au rechargement.
  if (Object.hasOwn(filters, "currentStatus__in") && !filters.currentStatus__in?.length) {
    query.currentStatus__in = "";
  }

  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === "") continue;
    const defaultValue = DEFAULT_FILTERS[key as keyof Filters];
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      // Compare with defaults for arrays
      const sorted = sortAsStrings(value);
      if (Array.isArray(defaultValue) && sameStringArray(sorted, sortAsStrings(defaultValue))) continue;
      // Store arrays in the URL as CSV (more compact than explode).
      query[key] = sorted.join(",");
    } else {
      if (value === defaultValue) continue;
      query[key] = String(value);
    }
  }

  return query;
}

function queryToFilters(query: Record<string, LocationQueryValue | LocationQueryValue[]>): Filters {
  return {
    ...DEFAULT_FILTERS,
    label: parseQueryParam(query.label),
    tag: parseQueryParamArray(query.tag) ?? [],
    link: parseQueryParam(query.link),
    priorityRestart: parseQueryParamArray(query.priorityRestart) as Filters["priorityRestart"],
    currentStatus__in:
      query.currentStatus__in === undefined
        ? DEFAULT_FILTERS.currentStatus__in
        : (parseQueryParamArray(query.currentStatus__in) as Filters["currentStatus__in"]),
    currentStatus__isNull: parseQueryParamBoolean(query.currentStatus__isNull) ?? DEFAULT_FILTERS.currentStatus__isNull,
    subscribersEmail: parseQueryParamBoolean(query.subscribersEmail) ?? DEFAULT_FILTERS.subscribersEmail,
    myApplications: parseQueryParamBoolean(query.myApplications) ?? DEFAULT_FILTERS.myApplications,
    homologationStatus: parseQueryParamsEnum(query.homologationStatus),
    homologationDateMode: parseQueryParamsEnum(query.homologationDateMode),
    homologationDateFrom: parseQueryParam(query.homologationDateFrom),
    homologationDateTo: parseQueryParam(query.homologationDateTo),
    compliancePresent__in: parseQueryParamArray(query.compliancePresent__in) as Filters["compliancePresent__in"],
    complianceAbsent__in: parseQueryParamArray(query.complianceAbsent__in) as Filters["complianceAbsent__in"],
    complianceUnset__in: parseQueryParamArray(query.complianceUnset__in) as Filters["complianceUnset__in"],
    page: parseQueryParamNumber(query.page) ?? 0,
    pageSize: parseQueryParamNumber(query.pageSize) ?? 15,
    sortBy: parseQueryParam(query.sortBy) ?? "label",
    order: (parseQueryParam(query.order) ?? "asc") as "asc" | "desc",
    hostingSite: parseQueryParam(query.hostingSite),
    hostingPlatform: parseQueryParam(query.hostingPlatform),
    hostingProvider: parseQueryParam(query.hostingProvider),
    hostingBuilding: parseQueryParam(query.hostingBuilding),
    hostingRoom: parseQueryParam(query.hostingRoom),
    organization: parseQueryParam(query.organization),
    actorType: parseQueryParam(query.actorType),
    actorEmail: parseQueryParam(query.actorEmail),
    iqGte: parseQueryParamNumber(query.iqGte) ?? 0,
    iqLte: parseQueryParamNumber(query.iqLte) ?? 100,
    iq__isNull: parseQueryParamBoolean(query.iq__isNull) ?? DEFAULT_FILTERS.iq__isNull,
    q: parseQueryParam(query.q),
    search: parseQueryParam(query.search),
    missingMoa: parseQueryParamBoolean(query.missingMoa),
    missingMoe: parseQueryParamBoolean(query.missingMoe),
    missingHosting: parseQueryParamBoolean(query.missingHosting),
    technologyEolStatus: ["eol", "eol-soon", "eoas-passed"].includes(parseQueryParam(query.technologyEolStatus) ?? "")
      ? (parseQueryParam(query.technologyEolStatus) as Filters["technologyEolStatus"])
      : undefined,
    is_part_of: parseQueryParamsEnum(query.is_part_of) ?? DEFAULT_FILTERS.is_part_of,
    in_replacement_of: parseQueryParamsEnum(query.in_replacement_of) ?? DEFAULT_FILTERS.in_replacement_of,
    is_service_user_of: parseQueryParamsEnum(query.is_service_user_of) ?? DEFAULT_FILTERS.is_service_user_of,
    is_data_user_of: parseQueryParamsEnum(query.is_data_user_of) ?? DEFAULT_FILTERS.is_data_user_of,
    use_sso_of: parseQueryParamsEnum(query.use_sso_of) ?? DEFAULT_FILTERS.use_sso_of,
    is_correlated_with: parseQueryParamsEnum(query.is_correlated_with) ?? DEFAULT_FILTERS.is_correlated_with,
    is_mediation_service: parseQueryParamsEnum(query.is_mediation_service) ?? DEFAULT_FILTERS.is_mediation_service,
    relationAppId: parseQueryParam(query.relationAppId),
    businessDivisionId: parseQueryParamArray(query.businessDivisionId) ?? [],
    dataSourceName: parseQueryParam(query.dataSourceName),
    millesime: parseQueryParamNumber(query.millesime),
  };
}

function cleanFilters(filters: Filters): Filters {
  const cleaned: Filters = { ...filters };
  for (const [key, value] of Object.entries(cleaned)) {
    if (typeof value === "number") continue;
    if (value == null || value === "" || (Array.isArray(value) && value.length === 0)) {
      delete cleaned[key as keyof Filters];
    }
  }
  return cleaned;
}

// La recherche doit rester utilisable même si le routeur refuse la mise à jour de l’URL.
function useFilterRouter() {
  const router = useRouter();
  return {
    replace(location: { query: LocationQuery }) {
      Promise.resolve(router.replace(location)).catch(() => {
        console.warn("Impossible de synchroniser les filtres avec l’URL.");
      });
    },
  };
}

function normalizeAverageIq(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function useApplicationSearch({ syncFromRoute = false } = {}) {
  const route = useRoute();
  const router = useFilterRouter();
  const accessContext = useSearchAccessContext();
  watch(accessContext, invalidateSearchAccess, { immediate: true, flush: "sync" });

  function scheduleSearch(immediate: boolean) {
    pendingSearch.value = { run: () => searchApplications(), delay: immediate ? 0 : 300 };
  }

  const filters = (sharedFilters ??= ref<Filters>({
    ...DEFAULT_FILTERS,
    ...queryToFilters(route.query),
  }));

  const page = computed({
    get: () => filters.value.page!,
    set: (val) => setFilter({ page: val }),
  });

  const pageSize = computed({
    get: () => filters.value.pageSize!,
    set: (val) => setFilter({ pageSize: val }),
  });

  function setFilter(values: Partial<Filters>) {
    Object.assign(filters.value, values);

    // Avoid keeping stale filter params in the URL when a filter is cleared.
    const nextQuery: Record<string, LocationQueryValue | LocationQueryValue[]> = { ...route.query };
    for (const key of Object.keys(DEFAULT_FILTERS)) {
      delete nextQuery[key];
    }
    Object.assign(nextQuery, filtersToQuery(filters.value));

    router.replace({ query: nextQuery });

    // Seule la saisie texte est débouncée ; cocher un filtre, trier ou changer
    // de page lance la recherche immédiatement.
    const needsDebounce = Object.keys(values).some((key) => DEBOUNCED_FILTER_KEYS.has(key));
    scheduleSearch(!needsDebounce);
  }

  function setOrder(ascending: boolean) {
    setFilter({ order: ascending ? "asc" : "desc" });
  }

  function hasActiveFilters(latestYear?: number, lockedMyApplications = false) {
    // Réutiliser la normalisation de l’URL, notamment pour les tableaux et
    // la sélection explicite d’aucun statut.
    const query = filtersToQuery(filters.value);
    delete query.page;
    delete query.pageSize;
    delete query.sortBy;
    delete query.order;
    if (lockedMyApplications) delete query.myApplications;
    if (latestYear != null && filters.value.millesime === latestYear) delete query.millesime;
    return Object.keys(query).length > 0;
  }

  function resetFilters(defaults: Filters = DEFAULT_FILTERS) {
    filters.value = { ...defaults };
    router.replace({ query: defaults.myApplications ? { myApplications: "true" } : {} });
    // Annule une éventuelle recherche débouncée en attente avant de relancer.
    scheduleSearch(true);
  }

  // `mergeCurrentFilters = false` : recherche indépendante des filtres de la page
  // courante (utilisée pour les suggestions, qui ne doivent hériter ni
  // des filtres ni du tri de la page de recherche).
  async function searchApplications(customFilters?: Partial<Filters>, store = true, mergeCurrentFilters = true) {
    invalidateSearchAccess(accessContext.value);
    const generation = accessGeneration;
    // Les appels « stockés » sont numérotés : si une requête plus récente est
    // partie entre-temps, la réponse courante est ignorée (anti-course).
    const searchId = store ? ++latestStoredSearchId : 0;
    const isCurrentStoredSearch = () => store && generation === accessGeneration && searchId === latestStoredSearchId;

    if (store) {
      isLoading.value = true;
      error.value = null;
    }

    try {
      const currentFilters = { ...(mergeCurrentFilters ? filters.value : DEFAULT_FILTERS), ...customFilters };
      const query = cleanFilters(currentFilters);

      const response = await api.applicationControllerSearch({ query });

      // Les suggestions ne sont pas stockées ici : leur promesse ne doit pas non
      // plus restituer une réponse obtenue avec les droits de l'ancien contexte.
      if (generation !== accessGeneration) throw new Error("Le contexte d'accès à la recherche a changé.");

      if (!isApiSuccess(response) || !response.data) {
        // Le serveur peut refuser la recherche avant que le profil local soit actualisé.
        const status = response.response?.status;
        if (isCurrentStoredSearch() && (status === 401 || status === 403)) clearSearchResults();
        throw new Error("Erreur lors de la recherche d'applications");
      }

      // Le total non filtré est mémoïsé dans le store : au plus un appel léger,
      // hors du chemin critique de la recherche.
      const statsStore = useStatisticsStore();
      statsStore.countApplications().catch(() => {});

      if (isCurrentStoredSearch()) {
        const points = response.data.technicalDebtPoints ?? [];
        statsStore.countTechnicalDebtPoints(points.length);

        results.value = response.data.results;
        technicalDebtPoints.value = points;

        total.value = response.data.total;
        averageIq.value = normalizeAverageIq(response.data.averageIq);
      }

      return response.data;
    } catch (err: unknown) {
      if (isCurrentStoredSearch()) {
        error.value = backendErrorMessage(err, "Erreur inconnue");
      }
      throw err;
    } finally {
      if (isCurrentStoredSearch()) {
        isLoading.value = false;
      }
    }
  }

  async function fetchTechnicalDebtPoints(customFilters?: Partial<Filters>): Promise<TechnicalDebtPoint[]> {
    const currentFilters = { ...filters.value, ...customFilters };
    const { page: _page, pageSize: _pageSize, ...query } = cleanFilters(currentFilters);
    const response = await api.technicalDebtControllerGetTechnicalDebtPoints({ query, throwOnError: true });
    return response.data ?? [];
  }

  // Seule la page relit son lien au montage. Un filtre monté ensuite ne
  // doit pas écraser une saisie dont la navigation est encore en cours.
  watch(
    () => [route.name, route.query] as const,
    ([name, q], previous) => {
      const nextFilters = queryToFilters(q);
      const currentQuery = filtersToQuery(filters.value);
      const nextQuery = filtersToQuery(nextFilters);

      // Une navigation vers une ancre peut fournir une nouvelle query identique.
      // Conserver le ref évite de recharger TIME et de supprimer sa cible de focus.
      if (
        Object.keys(currentQuery).length === Object.keys(nextQuery).length &&
        Object.entries(currentQuery).every(([key, value]) => value === nextQuery[key])
      ) {
        return;
      }

      filters.value = nextFilters;
      // Sur le catalogue déjà monté, une soumission du formulaire ou un retour
      // historique ne passe ni par setFilter, ni par onMounted.
      if (name === routeNames.SEARCHAPP && previous?.[0] === name) scheduleSearch(true);
    },
    { immediate: syncFromRoute },
  );

  return {
    filters,
    results,
    technicalDebtPoints,
    total,
    averageIq,
    page,
    pageSize,
    isLoading,
    isSearchPending,
    error,
    DEFAULT_FILTERS,
    TIME_DEFAULT_FILTERS,
    searchApplications,
    filtersToQuery,
    fetchTechnicalDebtPoints,
    setFilter,
    setOrder,
    hasActiveFilters,
    resetFilters,
  };
}
