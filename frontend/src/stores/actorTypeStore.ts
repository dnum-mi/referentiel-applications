import { backendErrorMessage } from "@/utils/api-error";
import { isApiSuccess } from "@/api/api-result";
import type { ActorTypeDto } from "@/client/types.gen.js";
import { defineStore } from "pinia";
import { ref } from "vue";
import api from "@/api/index.js";

export const useActorTypeStore = defineStore("actorTypeStore", () => {
  const actorTypes = ref<ActorTypeDto[]>([]);
  const isLoading = ref(false);
  const error = ref<string | null>(null);

  // Plusieurs onglets peuvent demander les types en parallèle. Seule la dernière
  // lecture peut remplacer la liste, notamment après la création d’un type.
  let latestRequest = 0;
  async function fetchAll(includeSystem = false): Promise<boolean> {
    const request = ++latestRequest;
    try {
      isLoading.value = true;
      const response = await api.actorTypeControllerFindAll({
        query: { pageSize: 0, includeSystem },
      });
      if (request !== latestRequest) return false;
      if (!isApiSuccess(response)) {
        throw new Error("Erreur lors de la récupération des types d'acteurs");
      }
      if (!Array.isArray(response.data?.results)) {
        throw new Error("Aucun type d'acteur trouvé");
      }
      actorTypes.value = response.data.results;
      error.value = null;
      return true;
    } catch (err) {
      if (request !== latestRequest) return false;
      console.error("❌ Erreur lors du chargement des types d'acteurs :", err);
      error.value = backendErrorMessage(err, "Erreur inconnue");
      return false;
    } finally {
      if (request === latestRequest) isLoading.value = false;
    }
  }

  async function fetchById(id: string): Promise<ActorTypeDto | undefined> {
    try {
      const response = await api.actorTypeControllerFindOne({ path: { id } });
      if (!isApiSuccess(response)) {
        throw new Error("Erreur lors de la récupération des types d'acteurs");
      }
      if (!response.data) {
        throw new Error("Aucun type d'acteur trouvé");
      }
      return response.data;
    } catch (err) {
      console.error(`❌ Erreur lors de la récupération du type d'acteur avec l'id ${id}`, err);
      return undefined;
    }
  }

  return {
    actorTypes,
    isLoading,
    error,
    fetchAll,
    fetchById,
  };
});
