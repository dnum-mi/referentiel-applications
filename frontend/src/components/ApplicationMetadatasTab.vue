<script setup lang="ts">
import { computed, ref, watch, onMounted } from "vue";
import type { ApplicationWithPerms } from "@/models/Application";
import { useMetadataStore } from "@/stores/metadataStore";
import { useRoute } from "vue-router";
import type { MetadataDto } from "@/client/types.gen";
import type { TableColumn, TableSortEvent } from "@/types/table";
import type { DataTablePageEvent } from "primevue/datatable";

const props = defineProps<{ application: ApplicationWithPerms }>();

const route = useRoute();
const metadataStore = useMetadataStore();

const currentPage = ref(0);
const pageSize = ref(5);
const firstIndex = computed(() => currentPage.value * pageSize.value);

const sortField = ref("Date");
const sortOrder = ref<number>(-1);

const fieldToSortBy: Record<string, string> = {
  Date: "createdAt",
  Auteur: "createdBy.email",
  Titre: "description",
};

const tableColumns: TableColumn[] = [
  { field: "Date", header: "Date", sortable: true },
  { field: "Auteur", header: "Auteur", sortable: true },
  { field: "Titre", header: "Titre", sortable: true },
  { field: "Actions", header: "Actions", sortable: false },
];

async function fetchMetadatas() {
  await metadataStore.fetchMetadatasByApplication(props.application.id, {
    page: currentPage.value,
    pageSize: pageSize.value,
    sortBy: fieldToSortBy[sortField.value] || "createdAt",
    order: sortOrder.value === -1 ? "desc" : "asc",
  });
}

watch([currentPage, pageSize, sortField, sortOrder], fetchMetadatas);
onMounted(fetchMetadatas);

function onSort(event: TableSortEvent) {
  sortField.value = event.sortField || "Date";
  sortOrder.value = event.sortOrder;
  currentPage.value = 0;
}

function onPage(event: DataTablePageEvent) {
  currentPage.value = event.page;
  pageSize.value = event.rows;
}

function getTitle(meta: MetadataDto): string {
  return (meta.description || "").split("\n")[0];
}

function formatAuthor(metadata: MetadataDto): string {
  const author = metadata.createdBy?.email || "Inconnu";
  // Modification faite sous impersonation : afficher aussi l'admin réel (#2226).
  return metadata.impersonator?.email ? `${author} (via ${metadata.impersonator.email})` : author;
}

const metadataRows = computed(() => {
  return (metadataStore.metadatas || []).map((metadata: MetadataDto) => ({
    Date: new Date(metadata.createdAt).toLocaleDateString("fr-FR"),
    Auteur: formatAuthor(metadata),
    Titre: getTitle(metadata),
    Actions: {
      id: metadata.id,
    },
  }));
});

const loading = computed(() => metadataStore.isLoading);
</script>

<template>
  <!-- #2864 : le chargement ne remplace le tableau qu'au premier affichage. Le démonter à chaque changement
       de page détruisait le bouton de pagination focalisé : le focus repartait sur l'en-tête du tableau. -->
  <AppLoader v-if="loading && metadataRows.length === 0" data-testid="modifications-loader" />
  <div v-else>
    <p>Nombre de consultations de l'application sur les 12 derniers mois : {{ application?.views }}</p>
    <RefAppTable
      :loading="loading"
      :items="metadataRows"
      :columns="tableColumns"
      :paginator="true"
      :lazy="true"
      :rows="pageSize"
      :first="firstIndex"
      :total-records="metadataStore.total"
      :sort-field="sortField"
      :sort-order="sortOrder"
      data-testid="modifications-table"
      empty-message="Aucune modification enregistrée."
      @sort="onSort"
      @page="onPage"
    >
      <template #body-Actions="{ data }">
        <router-link
          :to="{ name: 'metadata-detail', params: { id: data.Actions.id }, query: { from: route.fullPath } }"
          class="fr-btn fr-btn--secondary fr-btn--sm"
          data-testid="modifications-see-more-button"
        >
          Voir plus
        </router-link>
      </template>
    </RefAppTable>
  </div>
</template>
