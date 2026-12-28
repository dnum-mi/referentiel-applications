import { isApiSuccess } from "@/api/api-result";
import type { CorrelationSuggestionDto, CorrelationSuggestionStatus, RunCorrelationDetectionResultDto } from "@/client/types.gen";
import { defineStore } from "pinia";
import { ref } from "vue";
import api from "@/api/index";
import { useToasterStore } from "@/stores/toasterStore";

export interface FetchSuggestionsQuery {
  status?: CorrelationSuggestionStatus;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  order?: "asc" | "desc";
}

/**
 * Suggestions de corrélation entre applications (#2281), pour l'écran de revue
 * du panel admin. Consomme l'API correlation-suggestions du client généré.
 */
export const useCorrelationStore = defineStore("correlationStore", () => {
  const suggestions = ref<CorrelationSuggestionDto[]>([]);
  const total = ref(0);
  const isLoading = ref(false);

  let latestRequest = 0;

  function resetSuggestions() {
    latestRequest++;
    suggestions.value = [];
    total.value = 0;
    isLoading.value = false;
  }

  async function fetchSuggestions(query: FetchSuggestionsQuery = {}) {
    const request = ++latestRequest;
    isLoading.value = true;
    try {
      const response = await api.correlationSuggestionControllerFindAll({ query });
      if (request !== latestRequest) return;
      if (response.response?.status === 403) {
        resetSuggestions();
        throw new Error("Accès refusé aux suggestions de corrélation.");
      }
      if (response.data) {
        suggestions.value = response.data.results;
        total.value = response.data.total;
      }
    } finally {
      if (request === latestRequest) isLoading.value = false;
    }
  }

  async function reviewSuggestion(id: string, decision: "accept" | "reject"): Promise<CorrelationSuggestionDto | undefined> {
    const toaster = useToasterStore();
    const accepted = decision === "accept";
    try {
      const options = { path: { id } };
      const response = accepted
        ? await api.correlationSuggestionControllerAccept(options)
        : await api.correlationSuggestionControllerReject(options);
      // Un autre administrateur a pu revoir la suggestion entre l'affichage et le clic.
      if (response.response?.status === 409) {
        toaster.addErrorMessage("Cette suggestion vient d'être revue par ailleurs. La liste est rafraîchie.");
        return undefined;
      }
      if (response.response?.status === 404) {
        toaster.addErrorMessage("Cette suggestion n'existe plus. La liste est rafraîchie.");
        return undefined;
      }
      if (!isApiSuccess(response) || !response.data) throw new Error("Échec du traitement de la suggestion");
      toaster.addSuccessMessage(
        accepted
          ? "Suggestion acceptée : la relation de corrélation est visible sur les deux fiches."
          : "Suggestion rejetée : cette paire ne sera plus proposée.",
      );
      return response.data;
    } catch {
      toaster.addErrorMessage(accepted ? "Erreur lors de l'acceptation de la suggestion." : "Erreur lors du rejet de la suggestion.");
      return undefined;
    }
  }

  const acceptSuggestion = (id: string) => reviewSuggestion(id, "accept");
  const rejectSuggestion = (id: string) => reviewSuggestion(id, "reject");

  const isDetectionRunning = ref(false);

  /** Déclenche manuellement le moteur de détection (409 si un run est déjà en cours). */
  async function runDetection(): Promise<RunCorrelationDetectionResultDto | undefined> {
    const toaster = useToasterStore();
    isDetectionRunning.value = true;
    try {
      const response = await api.correlationSuggestionControllerRun();
      if (response.response?.status === 409) {
        toaster.addErrorMessage("Une détection est déjà en cours, réessayez dans un instant.");
        return undefined;
      }
      if (!isApiSuccess(response) || !response.data) {
        throw new Error("Erreur lors du lancement de la détection");
      }
      const { createdCount, updatedCount } = response.data;
      toaster.addSuccessMessage(`Détection terminée : ${createdCount} nouvelle(s) suggestion(s), ${updatedCount} rafraîchie(s).`);
      return response.data;
    } catch {
      toaster.addErrorMessage("Erreur lors du lancement de la détection.");
      return undefined;
    } finally {
      isDetectionRunning.value = false;
    }
  }

  return {
    suggestions,
    total,
    isLoading,
    isDetectionRunning,
    resetSuggestions,
    fetchSuggestions,
    acceptSuggestion,
    rejectSuggestion,
    runDetection,
  };
});
