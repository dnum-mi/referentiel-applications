import { isApiSuccess } from "@/api/api-result";
import type { CountByIqDto, CountByMonthDto, GetIqAvgGroupedDto } from "@/client/types.gen";
import { defineStore } from "pinia";
import { ref } from "vue";
import api from "@/api/index";

async function countApplicationsByMonth(): Promise<CountByMonthDto[]> {
  const response = await api.applicationControllerCountByMonth();
  if (!isApiSuccess(response) || !response.data) {
    throw new Error("Erreur lors de la récupération des applications par mois");
  }
  return response.data;
}

async function countApplicationsByIq(): Promise<CountByIqDto[]> {
  const response = await api.applicationControllerCountByIq();
  if (!isApiSuccess(response) || !response.data) {
    throw new Error("Erreur lors de la récupération des applications par IQ");
  }
  return response.data;
}

export const useStatisticsStore = defineStore("statisticsStore", () => {
  const totalApplications = ref<number | null>(null);
  const technicalDebtPointTotal = ref<number | null>(null);
  const isLoading = ref(false);
  const error = ref<string | null>(null);
  const iqStats = ref<GetIqAvgGroupedDto[]>([]);
  const totalCompliances = ref<number>();
  let latestComplianceRequest = 0;
  let latestIqRequest = 0;
  let latestApplicationCountRequest = 0;

  function invalidateApplicationCount() {
    latestApplicationCountRequest++;
    totalApplications.value = null;
  }

  function resetStats() {
    invalidateApplicationCount();
    latestIqRequest++;
    latestComplianceRequest++;
    iqStats.value = [];
    technicalDebtPointTotal.value = null;
    totalCompliances.value = undefined;
    isLoading.value = false;
    error.value = null;
  }

  async function countApplications(force = false) {
    // Le total (non filtré) ne bouge pas au fil des recherches : on ne le
    // recharge pas s'il est déjà connu, et on ne demande qu'une ligne — seul
    // `total` nous intéresse, pas les fiches complètes.
    //
    // `iq__isNull` est indispensable : sans lui, le DTO de recherche applique ses
    // valeurs par défaut `iqGte: 0` / `iqLte: 100` et écarte silencieusement les
    // fiches sans IQ — depuis #2563, toutes les décommissionnées et supprimées.
    // Ce total sert de dénominateur à « X application(s) trouvée(s) sur Y », dont
    // le numérateur, lui, les compte : Y devenait plus petit que X (#2495).
    if (!force && totalApplications.value !== null) return;
    const request = ++latestApplicationCountRequest;
    try {
      const response = await api.applicationControllerSearch({ query: { pageSize: 1, iq__isNull: true } });
      if (request !== latestApplicationCountRequest) return;
      totalApplications.value = isApiSuccess(response) ? (response.data?.total ?? null) : null;
    } catch (error) {
      if (request === latestApplicationCountRequest) totalApplications.value = null;
      throw error;
    }
  }

  function countTechnicalDebtPoints(count: number) {
    technicalDebtPointTotal.value = count;
  }

  async function fetchIqStats(from?: string, to?: string, groupBy: "day" | "week" | "month" | "year" = "month") {
    const request = ++latestIqRequest;
    isLoading.value = true;
    error.value = null;
    try {
      const response = await api.statsControllerGetIqAvgGrouped({ query: { from, to, groupBy } });
      if (request !== latestIqRequest) return;
      if (!isApiSuccess(response)) throw new Error("Erreur lors de la récupération des stats IQ");
      if (!response.data || !Array.isArray(response.data)) throw new Error("Données de stats IQ invalides");
      iqStats.value = response.data;
    } catch (cause) {
      if (request !== latestIqRequest) return;
      error.value = "Impossible de charger les statistiques IQ pour la période sélectionnée.";
      throw cause;
    } finally {
      if (request === latestIqRequest) isLoading.value = false;
    }
  }

  // fetch total compliance count
  const countCompliances = async () => {
    const request = ++latestComplianceRequest;
    const response = await api.complianceControllerCountAllCompliances();
    if (request !== latestComplianceRequest) return;
    if (!isApiSuccess(response)) {
      throw new Error("Erreur lors du comptage des conformités.");
    }
    totalCompliances.value = response.data;
    return totalCompliances.value;
  };

  return {
    // State properties
    iqStats,
    totalApplications,
    technicalDebtPointTotal,
    isLoading,
    totalCompliances,
    error,

    // Methods
    countCompliances,
    countApplications,
    invalidateApplicationCount,
    resetStats,
    countApplicationsByMonth,
    countApplicationsByIq,
    fetchIqStats,
    countTechnicalDebtPoints,
  };
});
