import { backendErrorMessage } from "@/utils/api-error";
import { isApiSuccess } from "@/api/api-result";
import { fetchWithTimeout } from "@/api/fetch-with-timeout";
import type {
  ApplicationControllerExportExcelViewData,
  ContactAdminDto,
  GristDocumentTablesDto,
  GristSyncReportDto,
  GristColumnField,
  GristSyncTargetDto,
  PatchApplicationDto,
} from "@/client/types.gen";
import type { Filters } from "@/composables/use-application-search";
import { ApplicationAccessDeniedError, type APP_PERMISSIONS, type ApplicationWithPerms } from "@/models/Application";
import { computed, ref } from "vue";
import api from "@/api/index";
import router from "@/router";
import { routeNames } from "@/router/route-names";
import { useToasterStore } from "@/stores/toasterStore";
import { useStatisticsStore } from "@/stores/statisticsStore";
import { downloadBlob } from "@/utils/download-blob";

/// Délai de la synchronisation Grist, bien au-delà du délai par défaut des appels d'API.
const GRIST_SYNC_TIMEOUT_MS = 5 * 60_000;

// La génération d'un export Excel peut dépasser le délai des appels API ordinaires.
const EXCEL_EXPORT_TIMEOUT_MS = 5 * 60_000;
const XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const useApplicationStore = defineStore("applicationStore", () => {
  const applicationsById = ref<Record<string, ApplicationWithPerms>>({});
  const currentAppId = ref<string>();

  const application = computed(() => (currentAppId.value ? applicationsById.value[currentAppId.value] : undefined));
  const isLoading = ref(false);
  const toaster = useToasterStore();

  let accessGeneration = 0;
  function resetApplications() {
    accessGeneration++;
    applicationsById.value = {};
    currentAppId.value = undefined;
    isLoading.value = false;
  }

  function checkAccess(generation: number, applicationId: string, status?: number) {
    if (generation !== accessGeneration) throw new Error("Le périmètre des applications a changé.");
    if (status === 403) {
      delete applicationsById.value[applicationId];
      throw new ApplicationAccessDeniedError();
    }
  }

  const getMyPerms = async (applicationId: string): Promise<Set<APP_PERMISSIONS>> => {
    const generation = accessGeneration;
    const response = await api.applicationControllerGetMyPerms({ path: { applicationId } });
    checkAccess(generation, applicationId, response.response?.status);
    return new Set(response.data);
  };

  const fetchApplication = async (applicationId: string, setCurrent = true): Promise<ApplicationWithPerms> => {
    const generation = accessGeneration;
    try {
      isLoading.value = true;
      if (setCurrent) {
        currentAppId.value = applicationId;
      }
      const response = await api.applicationControllerFindOne({ path: { applicationId } });
      checkAccess(generation, applicationId, response.response?.status);
      if (!response.data || !isApiSuccess(response)) {
        throw new Error("Erreur lors de la récupération de l'application.");
      }
      const myPerms = await getMyPerms(applicationId);
      const applicationWithPerms = { ...response.data, myPerms };
      applicationsById.value[response.data.id] = applicationWithPerms;
      return applicationWithPerms;
    } finally {
      if (generation === accessGeneration) isLoading.value = false;
    }
  };

  // #2593 : n'est appelé que si l'utilisateur n'a pas la lecture complète de l'application
  // (cf. ApplicationPage.vue), pour proposer un contact mailto vers l'admin le plus pertinent.
  const getContactAdmin = async (applicationId: string): Promise<ContactAdminDto> => {
    const response = await api.applicationControllerGetContactAdmin({ path: { applicationId } });
    if (!response.data) {
      throw new Error("Erreur lors de la récupération de l'administrateur à contacter.");
    }
    const current = applicationsById.value[applicationId];
    if (current) {
      applicationsById.value[applicationId] = { ...current, contactAdmin: response.data };
    }
    return response.data;
  };

  const patchApplication = async (app: PatchApplicationDto & { id: string }): Promise<ApplicationWithPerms> => {
    const payload: PatchApplicationDto = {
      label: app.label,
      shortName: app.shortName ?? undefined,
      description: app.description,
      targetPopulations: app.targetPopulations,
      purposes: app.purposes,
      tags: app.tags,
      type: app.type,
      priorityRestart: app.priorityRestart,
      businessDivisionIds: app.businessDivisionIds ?? [],
    };

    const response = await api.applicationControllerUpdate({
      path: { applicationId: app.id },
      body: payload,
    });
    if (!isApiSuccess(response) || !response.data) {
      throw response.error ?? new Error("Aucune fiche reçue après la mise à jour de l’application.");
    }
    const myPerms: Set<APP_PERMISSIONS> | undefined = applicationsById.value[app.id]?.myPerms ?? (await getMyPerms(app.id));

    return {
      ...response.data,
      myPerms,
    };
  };

  const patchApplicationsQuality = async (): Promise<string> => {
    const response = await api.applicationControllerUpdateAllApplicationsQuality();
    if (!response.data) {
      toaster.addErrorMessage("Erreur lors de la mise à jour des indices de qualité.");
      throw new Error("Erreur lors de la mise à jour des indices de qualité.");
    }
    return response.data;
  };

  const deleteApplication = async (applicationId: string): Promise<void> => {
    const response = await api.applicationControllerRemove({ path: { applicationId } });
    if (!isApiSuccess(response)) {
      const message = backendErrorMessage(response.error, GENERIC_DELETION_ERROR);
      toaster.addErrorMessage(message);
      throw new Error(message, { cause: response.error });
    }
    useStatisticsStore().invalidateApplicationCount();
    toaster.addSuccessMessage("Application supprimée définitivement avec succès.");
    try {
      await router.push({ name: routeNames.SEARCHAPP });
    } catch {
      toaster.addErrorMessage("Impossible de revenir au catalogue des applications.");
    }
  };

  const downloadExcel = async (filters: Filters, view?: ApplicationControllerExportExcelViewData["body"]): Promise<void> => {
    const generation = accessGeneration;
    const fetchExcel: typeof fetch = (input, init) => fetchWithTimeout(input, init, EXCEL_EXPORT_TIMEOUT_MS);
    const options = {
      query: { ...cleanFilters(filters), pageSize: 0 },
      parseAs: "blob" as const,
      fetch: fetchExcel,
    };
    const response = view
      ? await api.applicationControllerExportExcelView({ ...options, body: view })
      : await api.applicationControllerExportExcel(options);

    if (generation !== accessGeneration) return;
    if (!isApiSuccess(response) || !response.data) {
      throw new Error("Erreur lors de l'export Excel.", { cause: response.error });
    }

    const blob = new Blob([response.data], { type: XLSX_CONTENT_TYPE });
    const date = new Date().toISOString().split("T")[0];
    downloadBlob(blob, view ? `applications_vue_export_${date}.xlsx` : `applications_export_${date}.xlsx`);
  };

  const downloadHtml = async (filters: Filters): Promise<void> => {
    const generation = accessGeneration;
    const query = cleanFilters(filters);
    query.pageSize = 0;
    const response = await api.applicationControllerExportHtml({ query, parseAs: "blob" });
    if (generation !== accessGeneration) return;
    if (!isApiSuccess(response) || !response.data) throw new Error("Erreur lors de l’export HTML.");
    const date = new Date().toISOString().split("T")[0];
    downloadBlob(new Blob([response.data], { type: "text/html;charset=utf-8" }), `applications_export_${date}.html`);
  };

  // Écrit dans les documents Grist du profil les applications correspondant aux filtres, avec les
  // colonnes `columns` (champs des colonnes visibles du tableau, dans leur ordre).
  /// Sans `targets`, chaque document du profil est synchronisé dans sa première table RefApp.
  const syncWithGrist = async (
    filters: Filters = {},
    targets?: GristSyncTargetDto[],
    columns?: GristColumnField[],
  ): Promise<GristSyncReportDto> => {
    const response = await api.gristControllerSetup({
      query: cleanFilters(filters),
      body: { targets, columns },
      // Les documents sont écrits l'un après l'autre, en plusieurs appels à Grist chacun : la
      // synchronisation dépasse souvent le délai par défaut, et l'abandonner ne l'arrête pas.
      fetch: (request) => fetchWithTimeout(request, undefined, GRIST_SYNC_TIMEOUT_MS),
    });
    if (!isApiSuccess(response) || !response.data) {
      throw new Error("Erreur lors de la synchronisation avec Grist.");
    }
    return response.data;
  };

  const listGristTables = async (): Promise<GristDocumentTablesDto[]> => {
    const response = await api.gristControllerTables();
    if (!isApiSuccess(response) || !response.data) {
      throw new Error("Erreur lors de la lecture des documents Grist.");
    }
    return response.data;
  };

  const downloadProductPowerpoint = async (applicationId: string): Promise<void> => {
    const generation = accessGeneration;
    const response = await api.applicationControllerExportProductPowerpoint({
      path: { applicationId },
      parseAs: "blob",
    });
    if (generation !== accessGeneration) return;
    if (!isApiSuccess(response) || !response.data) {
      throw new Error("Erreur lors de l'export PowerPoint.");
    }
    const blob = new Blob([response.data], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
    downloadBlob(blob, `fiche-produit-${applicationId}.pptx`);
  };

  const downloadProductHtml = async (applicationId: string): Promise<void> => {
    const generation = accessGeneration;
    const response = await api.applicationControllerExportProductHtml({ path: { applicationId }, parseAs: "blob" });
    if (generation !== accessGeneration) return;
    if (!isApiSuccess(response) || !response.data) throw new Error("Erreur lors de l’export de la fiche produit HTML.");
    downloadBlob(new Blob([response.data], { type: "text/html;charset=utf-8" }), `fiche-produit-${applicationId}.html`);
  };

  return {
    application,
    applicationsById,
    currentAppId,
    isLoading,
    resetApplications,
    getMyPerms,
    getContactAdmin,
    fetchApplication,
    patchApplication,
    patchApplicationsQuality,
    deleteApplication,
    downloadExcel,
    downloadHtml,
    syncWithGrist,
    listGristTables,
    downloadProductPowerpoint,
    downloadProductHtml,
  };
});

function cleanFilters(filters: Filters = {}) {
  return Object.fromEntries(
    Object.entries(filters).filter(([_, value]) => {
      if (value === "" || value === null || value === undefined) return false;
      if (Array.isArray(value) && value.length === 0) return false;
      return true;
    }),
  );
}

const GENERIC_DELETION_ERROR = "Erreur lors de la suppression définitive de l'application.";
