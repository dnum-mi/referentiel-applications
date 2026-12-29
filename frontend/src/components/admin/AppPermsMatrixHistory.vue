<script setup lang="ts">
import { isApiSuccess } from "@/api/api-result";
import api from "@/api/index";
import type { AppPermsMatrixHistoryDto, PermissionAuditDto } from "@/client/types.gen";
import AppLoader from "@/components/AppLoader.vue";
import RefAppTable from "@/components/RefAppTable.vue";
import { formatDate } from "@/composables/use-date";
import type { TableColumn } from "@/types/table";
import { computed, onMounted, ref } from "vue";

const logs = ref<AppPermsMatrixHistoryDto[]>([]);
const isLoading = ref(false);
const errorMessage = ref("");

const headers: TableColumn[] = [
  { field: "Date", header: "Date", sortable: true },
  { field: "Detail", header: "Détail", sortable: false },
  { field: "Modifié par", header: "Modifié par", sortable: true },
];

const operationLabels: Record<PermissionAuditDto["operation"], string> = {
  roleCreated: "Création du rôle",
  roleUpdated: "Modification du rôle",
  roleDeleted: "Suppression du rôle",
  rolePermissions: "Modification des droits du rôle",
  actorPermissions: "Modification des droits du type d’acteur",
  roleAssigned: "Rattachement du type d’acteur",
  actorsTransferred: "Réaffectation des acteurs",
  roleUnassigned: "Fin du rattachement du type d’acteur",
};

function displayValue(value: string | boolean | null) {
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  return value ?? "—";
}

function historyDetail(log: AppPermsMatrixHistoryDto) {
  if (!log.details)
    return log.description
      .replace(/<\/?b>/g, "")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&");
  return [
    operationLabels[log.details.operation],
    ...log.details.objects.flatMap((object) => [
      `${object.label} (${object.code ?? object.id})`,
      ...object.changes.map((c) => `${c.label} : ${displayValue(c.before)} → ${displayValue(c.after)}`),
    ]),
  ].join("\n");
}

function historyAuthor(log: AppPermsMatrixHistoryDto) {
  const author = log.changedByEmail ?? "Système / utilisateur supprimé";
  return log.impersonatorEmail ? `${author} (via ${log.impersonatorEmail})` : author;
}

const rows = computed(() =>
  logs.value.map((log) => ({
    id: log.id,
    // Objet Date brut (pas la chaîne formatée) pour que le tri chronologique de RefAppTable
    // fonctionne correctement ; l'affichage formaté se fait via le slot #body-Date.
    Date: new Date(log.createdAt),
    Detail: historyDetail(log),
    "Modifié par": historyAuthor(log),
  })),
);

async function fetchLogs() {
  isLoading.value = true;
  errorMessage.value = "";
  try {
    const response = await api.actorTypeControllerGetMatrixHistory();
    if (isApiSuccess(response) && response.data) {
      logs.value = response.data;
    } else {
      throw new Error("Failed to fetch perms matrix history");
    }
  } catch (error) {
    console.error("Error fetching perms matrix history:", error);
    errorMessage.value = "Erreur lors du chargement de l'historique des modifications.";
  } finally {
    isLoading.value = false;
  }
}

onMounted(fetchLogs);
</script>

<template>
  <div data-testid="app-perms-matrix-history">
    <div
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
      :class="errorMessage ? 'fr-alert fr-alert--error' : undefined"
      data-testid="app-perms-matrix-history-error"
    >
      <p v-if="errorMessage">{{ errorMessage }}</p>
    </div>

    <div v-if="!errorMessage && !isLoading && logs.length === 0" class="text-center" data-testid="app-perms-matrix-history-empty">
      <p>Aucune modification enregistrée.</p>
    </div>

    <div v-else-if="!errorMessage">
      <AppLoader v-if="isLoading" data-testid="app-perms-matrix-history-loader" />
      <RefAppTable
        v-else
        :items="rows"
        :columns="headers"
        sort-field="Date"
        :sort-order="-1"
        empty-message="Aucune modification enregistrée."
        data-testid="app-perms-matrix-history-table"
      >
        <template #body-Date="{ data }">
          {{ formatDate(data.Date) }}
        </template>
        <template #body-Detail="{ data }">
          <span class="history-detail">{{ data.Detail }}</span>
        </template>
      </RefAppTable>
    </div>
  </div>
</template>

<style scoped>
.history-detail {
  white-space: pre-wrap;
}
</style>
