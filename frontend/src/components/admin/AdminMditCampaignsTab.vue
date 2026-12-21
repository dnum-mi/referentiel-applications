<script setup lang="ts">
import { computed, onMounted } from "vue";
import type { MditCampaignDto } from "@/client/types.gen";
import MditCampaignActions from "./MditCampaignActions.vue";
import { usePaginatedTable } from "@/composables/use-paginated-table";
import api from "@/api";
import RefAppTable from "@/components/RefAppTable.vue";
import type { TableColumn } from "@/types/table";

const { data, isLoading, hasLoadedOnce, errorMessage, itemsPerPage, firstIndex, onPage, refresh } = usePaginatedTable<MditCampaignDto>(
  15,
  (query) => api.mditCampaignControllerFindAll({ query }),
  "Erreur lors du chargement des campagnes dette IT.",
);

const headers = [
  { key: "year", label: "Millésime" },
  { key: "label", label: "Libellé" },
  { key: "isActive", label: "Active" },
  { key: "actions", label: "Actions" },
] as const;

const tableColumns: TableColumn[] = headers.map((h) => ({
  field: h.key,
  header: h.label,
  sortable: false,
}));

const tableRows = computed(() =>
  data.value.results.map((campaign) => ({
    year: campaign.year,
    label: campaign.label ?? "—",
    isActive: campaign.isActive ? "Oui" : "Non",
    actions: campaign,
  })),
);

onMounted(refresh);
</script>

<template>
  <div class="header-row">
    <h2 class="fr-h1" data-testid="admin-campaigns-title">Gestion des campagnes dette IT</h2>

    <MditCampaignActions @fetch-campaigns="refresh" />
  </div>

  <div role="alert" :class="errorMessage ? 'fr-alert fr-alert--error fr-mb-2w' : undefined">
    <p v-if="errorMessage">{{ errorMessage }}</p>
  </div>
  <button v-if="errorMessage && !hasLoadedOnce" type="button" class="fr-btn" @click="refresh">Réessayer</button>

  <!-- #2864 : le chargement ne remplace le tableau qu'au premier affichage. Le démonter à chaque changement
       de page détruisait le bouton de pagination focalisé : le focus repartait sur l'en-tête du tableau. -->
  <div v-if="isLoading && !hasLoadedOnce" class="fr-alert fr-alert--info" data-testid="admin-campaigns-loading">
    <p>Chargement des campagnes...</p>
  </div>

  <div v-else-if="hasLoadedOnce">
    <RefAppTable
      :loading="isLoading"
      :items="tableRows"
      :columns="tableColumns"
      :paginator="true"
      :lazy="true"
      :rows="itemsPerPage"
      :first="firstIndex"
      :total-records="data.total"
      data-testid="admin-campaigns-table"
      @page="onPage"
    >
      <template #body-actions="{ data: row }">
        <MditCampaignActions :campaign="row.actions" @fetch-campaigns="refresh" />
      </template>
    </RefAppTable>
  </div>
</template>

<style scoped>
.header-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
</style>
