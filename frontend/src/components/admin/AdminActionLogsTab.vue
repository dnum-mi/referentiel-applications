<script setup lang="ts">
import { usePaginatedTable } from "@/composables/use-paginated-table";
import api from "@/api/index";
import type { ActionLogDto } from "@/client/types.gen";
import RefAppTable from "@/components/RefAppTable.vue";
import { formatDate } from "@/composables/use-date";
import { PERMISSIONS_LABELS, RolesWording } from "@/utils/roles-utils";
import type { TableColumn } from "@/types/table";
import { DsfrSearchBar } from "@gouvminint/vue-dsfr";
import { watchDebounced } from "@vueuse/core";

const search = ref("");
const createdAtGte = ref("");
const createdAtLte = ref("");

const { data, isLoading, hasLoadedOnce, errorMessage, itemsPerPage, firstIndex, onPage, refresh, resetPage } =
  usePaginatedTable<ActionLogDto>(
    20,
    (query) =>
      api.actionLogControllerFindAll({
        query: {
          ...query,
          search: search.value || undefined,
          createdAtGte: createdAtGte.value ? new Date(createdAtGte.value).toISOString() : undefined,
          createdAtLte: createdAtLte.value ? new Date(createdAtLte.value).toISOString() : undefined,
        },
      }),
    "Erreur lors du chargement du journal des actions.",
  );

const statusMessage = computed(() => {
  if (isLoading.value) return "Chargement du journal des actions…";
  if (!hasLoadedOnce.value || errorMessage.value) return "";
  if (data.value.total === 0) return "Aucune action journalisée.";
  return `${data.value.total} action${data.value.total > 1 ? "s" : ""} journalisée${data.value.total > 1 ? "s" : ""}.`;
});
const columns: TableColumn[] = [
  { field: "date", header: "Date et heure", sortable: false },
  { field: "method", header: "Méthode", sortable: false },
  { field: "path", header: "Chemin", sortable: false },
  { field: "statusCode", header: "Statut", sortable: false },
  { field: "user", header: "Utilisateur", sortable: false },
];

function formatAccess(log: ActionLogDto): string | null {
  if (!log.accessRole) return null;
  const grant = log.accessPermission ? PERMISSIONS_LABELS[log.accessPermission] : RolesWording[log.accessRole];
  const scope = log.accessScope ?? (log.statusCode < 400 ? "Périmètre global" : "Sans périmètre défini");
  return `${grant} · ${scope}`;
}

function formatUser(log: ActionLogDto): string {
  return log.impersonator?.email ? `${log.user.email} (via ${log.impersonator.email})` : log.user.email;
}

const tableRows = computed(() =>
  data.value.results.map((log: ActionLogDto) => ({
    id: log.id,
    date: formatDate(log.createdAt),
    access: formatAccess(log),
    method: log.method,
    path: log.path,
    statusCode: log.statusCode,
    user: formatUser(log),
  })),
);

watchDebounced(search, resetPage, { debounce: 300 });
watch([createdAtGte, createdAtLte], resetPage);

// L'onglet est gardé en vie par le <KeepAlive> d'AdminPage : onMounted ne se déclenche
// qu'une fois. onActivated couvre le montage initial ET chaque retour sur l'onglet.
onActivated(refresh);
</script>

<template>
  <div>
    <h2 class="fr-h1" data-testid="admin-action-logs-title">Journal des actions</h2>
    <p>Ce journal répertorie les créations, modifications et suppressions ainsi que les consultations et exports du menu Technologies.</p>

    <div class="fr-grid-row fr-grid-row--gutters fr-mb-2w">
      <div class="fr-col-12 fr-col-md-6">
        <DsfrSearchBar
          v-model.trim="search"
          label="Rechercher"
          placeholder="Recherche par chemin ou par email"
          button-text="Rechercher"
          data-testid="admin-action-logs-search"
        />
      </div>
      <div class="fr-col-6 fr-col-md-3">
        <DsfrInputGroup
          v-model="createdAtGte"
          label="Date de début"
          label-visible
          type="datetime-local"
          data-testid="admin-action-logs-date-from"
        />
      </div>
      <div class="fr-col-6 fr-col-md-3">
        <DsfrInputGroup
          v-model="createdAtLte"
          label="Date de fin"
          label-visible
          type="datetime-local"
          data-testid="admin-action-logs-date-to"
        />
      </div>
    </div>

    <div
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
      :class="errorMessage ? 'fr-alert fr-alert--error fr-mb-2w' : undefined"
      data-testid="admin-action-logs-error"
    >
      <p v-if="errorMessage">{{ errorMessage }}</p>
    </div>

    <output class="fr-sr-only" aria-live="polite" aria-atomic="true" data-testid="admin-action-logs-status">{{ statusMessage }}</output>

    <div v-if="isLoading && !hasLoadedOnce" class="fr-alert fr-alert--info" data-testid="admin-action-logs-loading">
      <p>Chargement du journal...</p>
    </div>

    <div v-else-if="hasLoadedOnce">
      <div v-if="data.results.length === 0" class="fr-card fr-p-3w">
        <p class="fr-text--center fr-mb-0">Aucune action journalisée.</p>
      </div>

      <RefAppTable
        v-else
        :items="tableRows"
        :columns="columns"
        data-key="id"
        :loading="isLoading"
        :lazy="true"
        :paginator="true"
        :rows="itemsPerPage"
        :first="firstIndex"
        :total-records="data.total"
        data-testid="admin-action-logs-table"
        @page="onPage"
      >
        <template #body-path="{ data: row }">
          {{ row.path }}
          <p v-if="row.access" class="fr-text--sm fr-mb-0">{{ row.access }}</p>
        </template>
      </RefAppTable>
    </div>
  </div>
</template>
