<script setup lang="ts">
import { useRelationManager, type RelationRow } from "@/composables/use-relation-manager";
import type { ApplicationWithPerms } from "@/models/Application";
import { useRelationStore } from "@/stores/relationStore";
import { useToasterStore } from "@/stores/toasterStore";
import type { TableColumn } from "@/types/table";
import type { DataTablePageEvent } from "primevue/datatable";
import { computed, onDeactivated, ref, watch } from "vue";
import RefAppTable from "./RefAppTable.vue";
import RelationshipGraph from "./RelationShipGraph.vue";
import { Permission } from "@/client";
import type { RelationCreate } from "@/models/relations";
import { useAppPermission } from "@/composables/use-app-permission";

defineOptions({ inheritAttrs: false });

const props = defineProps<{ application: ApplicationWithPerms; isMobile?: boolean }>();
const emit = defineEmits<{ "update:application": [] }>();

const isLoading = ref(false);
const canEdit = useAppPermission(() => props.application.myPerms, [Permission.RELATION_WRITE]);
const toaster = useToasterStore();

const relationManager = useRelationManager(() => props.application.id);
const {
  headers,
  rows,
  selectedRelationIds,
  currentPage,
  showDeleteConfirmation,
  isDeleting,
  deleteError,
  isAddRelationModalOpen,
  isCreating,
  successorForbidden,
  isEditRelationModalOpen,
  relationToEdit,
  removeSelectedRelations,
  confirmDelete,
  cancelDelete,
  openAddRelationModal,
  closeAddRelationModal,
  handleCreateRelation,
  closeEditRelationModal,
  handleUpdateRelation,
} = relationManager;

// Convert headers array to TableColumn[] and normalize field names
const fieldMap: Record<string, string> = {
  Sélection: "selection",
  "Application Source": "applicationSource",
  Relation: "relation",
  "Application Cible": "applicationCible",
  "Service de médiation": "mediationService",
  Actions: "actions",
};

const tableColumns: TableColumn[] = headers.map((header: string) => ({
  field: fieldMap[header] || header,
  header: header,
  sortable: !["Sélection", "Actions"].includes(header),
}));

const normalizedRows = computed(() =>
  rows.value.map((row) => ({
    selection: row.Sélection,
    applicationSource: row["Application Source"],
    relation: row.Relation,
    applicationCible: row["Application Cible"].label,
    applicationCibleId: row["Application Cible"].id,
    mediationService: row["Service de médiation"].label || "",
    mediationServiceId: row["Service de médiation"].id,
    actions: row.Actions,
    originalRow: row,
  })),
);

const isDeleteDisabled = computed(() => isDeleting.value || selectedRelationIds.value.length === 0);

const pageSize = ref(10);
const firstIndex = computed(() => currentPage.value * pageSize.value);

const viewMode = ref<"list" | "graph">("list");
onDeactivated(() => {
  viewMode.value = "list";
});

// --- Boutons principaux ---
const mainButtons = computed(() => [
  {
    label: "Liste",
    icon: "fr-icon-list-unordered",
    iconOnly: false,
    title: "Vue liste des relations",
    onClick: () => (viewMode.value = "list"),
    tertiary: viewMode.value !== "list",
    "aria-pressed": viewMode.value === "list",
  },
  {
    label: "Graphe",
    icon: "fr-icon-eye-line",
    iconOnly: false,
    title: "Vue graphe des relations",
    onClick: () => (viewMode.value = "graph"),
    tertiary: viewMode.value !== "graph",
    "aria-pressed": viewMode.value === "graph",
  },
]);

const addRelationButton = computed(() => ({
  label: "Ajouter une relation",
  icon: "fr-icon-add-line",
  onClick: onAddRelationClick,
  disabled: !canEdit.value || isCreating.value,
}));

// --- Fonctions actions ---
function onAddRelationClick() {
  openAddRelationModal();
}
function onDeleteSelectedClick() {
  removeSelectedRelations();
}
function onEditRelation(row: RelationRow) {
  row.Actions.edit();
}
function onDeleteRelation(row: RelationRow) {
  row.Actions.delete();
}
async function onAddRelation(relation: RelationCreate) {
  if (await handleCreateRelation(relation)) emit("update:application");
}

function onPage(event: DataTablePageEvent) {
  currentPage.value = event.page;
  pageSize.value = event.rows;
}

const relationsStore = useRelationStore();
const graphRefreshKey = ref(0);
watch(
  () => relationsStore.relations,
  () => {
    graphRefreshKey.value++;
  },
);

watch(
  () => props.application.id,
  async (applicationId, _previous, onCleanup) => {
    viewMode.value = "list";
    let current = true;
    const contextVersion = relationsStore.beginContext(applicationId);
    onCleanup(() => {
      current = false;
      relationsStore.clearRelations(contextVersion);
    });
    isLoading.value = true;
    try {
      await relationsStore.fetchRelationsByApplication(applicationId);
    } catch (error) {
      if (!current) return;
      console.error(error);
      toaster.addErrorMessage("Erreur lors du chargement des relations.");
    } finally {
      if (current) isLoading.value = false;
    }
  },
  { immediate: true },
);
</script>

<template>
  <AppLoader v-if="isLoading" data-testid="relationship-loader" />
  <!-- Header avec boutons -->
  <div v-else class="fr-grid-row fr-grid-row--middle fr-mb-3w" v-bind="$attrs" data-testid="relations-header">
    <div class="fr-col">
      <!-- Sur mobile, le titre de l’accordéon Relations introduit déjà le contenu. -->
      <component :is="props.isMobile ? 'p' : 'h2'" class="fr-h3 fr-mb-0">Gestion des relations</component>
    </div>
    <div class="fr-col main-buttons-row">
      <div>
        <DsfrButtonGroup
          :buttons="mainButtons"
          class="fr-btns-group--inline fr-btns-group--icon-left"
          inline-layout-when="always"
          aria-label="Vue des relations"
        />
        <DsfrButton v-bind="addRelationButton" />
      </div>
    </div>
  </div>
  <RelationshipGraph
    v-if="!isLoading"
    :application-id="props.application.id"
    :view-mode="viewMode"
    :refresh-key="graphRefreshKey"
    :is-mobile="props.isMobile"
  />

  <!-- List View -->
  <div v-if="!isLoading && viewMode === 'list'">
    <!-- Delete selected button -->
    <div v-if="!props.isMobile" class="global-delete" data-testid="relations-delete-container">
      <DsfrButton
        type="button"
        tertiary
        icon="fr-icon-delete-line"
        :disabled="isDeleteDisabled || !canEdit"
        data-testid="relation-delete-selected-btn"
        title="Supprimer les relations sélectionnées"
        aria-label="Supprimer la sélection"
        @click="onDeleteSelectedClick"
      >
        Supprimer la sélection
      </DsfrButton>
    </div>

    <!-- Empty state -->
    <div v-if="rows.length === 0" class="text-center" data-testid="relations-empty">
      <p>Aucune relation définie.</p>
    </div>

    <!-- Data table for desktop -->
    <div v-else-if="!props.isMobile">
      <RefAppTable
        :items="normalizedRows"
        :caption="`Relations directes de ${props.application.label}`"
        :columns="tableColumns"
        :paginator="true"
        :rows="pageSize"
        :first="firstIndex"
        :total-records="normalizedRows.length"
        data-testid="relations-table"
        @page="onPage"
      >
        <template #body-selection="{ data }">
          <input
            v-model="selectedRelationIds"
            type="checkbox"
            :disabled="isDeleting"
            :value="data.selection"
            :aria-label="`Sélectionner la relation ${data.applicationSource} - ${data.applicationCible} (${data.relation})`"
            :data-testid="`relation-row-select-${data.selection}`"
          />
        </template>

        <template #body-applicationCible="{ data }">
          <a :href="`/applications/${data.applicationCibleId}`" class="fr-link" data-testid="relation-target-link">
            {{ data.applicationCible }}
          </a>
        </template>

        <template #body-relation="{ data }">
          <DsfrTag
            v-if="data.relation"
            :label="String(data.relation)"
            small
            class="relation-type-tag"
            :data-testid="`relation-type-tag-${data.relation}`"
          />
          <template v-else>Type inconnu</template>
        </template>

        <template #body-mediationService="{ data }">
          <a
            v-if="data.mediationService && data.mediationServiceId"
            :href="`/applications/${data.mediationServiceId}`"
            class="fr-link"
            data-testid="relation-target-link"
          >
            {{ data.mediationService }}
          </a>
          <template v-else> - </template>
        </template>

        <template #body-actions="{ data }">
          <DsfrButton
            tertiary
            size="sm"
            icon="fr-icon-edit-line"
            :disabled="!canEdit"
            data-testid="relation-edit-btn"
            title="Modifier la relation"
            aria-label="Modifier la relation"
            @click="() => data.actions.edit()"
          >
            Modifier
          </DsfrButton>
        </template>
      </RefAppTable>
    </div>

    <!-- Mobile cards -->
    <div v-else class="relation-card-list">
      <div v-for="row in rows as RelationRow[]" :key="row.id" class="relation-card fr-mb-2w" data-testid="relation-card">
        <DsfrCard
          :title="row['Application Cible'].label || '—'"
          title-tag="h4"
          :description="row['Relation'] || ''"
          :title-link-attrs="{ 'data-testid': `relation-card-link-${row.id}` }"
          :link="`/applications/${row['Application Cible'].id}`"
          :buttons="[
            {
              label: 'Modifier',
              icon: 'fr-icon-edit-line',
              tertiary: true,
              size: 'sm',
              disabled: !canEdit,
              onClick: (event?: Event) => {
                event?.stopPropagation();
                onEditRelation(row);
              },
            },
            {
              label: 'Supprimer',
              icon: 'fr-icon-delete-line',
              tertiary: true,
              size: 'sm',
              disabled: !canEdit || isDeleting,
              onClick: (event?: Event) => {
                event?.stopPropagation();
                onDeleteRelation(row);
              },
            },
          ]"
          size="sm"
          :no-arrow="true"
          class="fr-p-0"
          :data-testid="`relation-card-${row.id}`"
        >
          <template #start-details>
            <DsfrTag
              :label="row['Relation'] || 'Type inconnu'"
              small
              class="fr-mr-2w relation-type-tag"
              :data-testid="`relation-type-tag-${row.id}`"
            />
          </template>
          <template #end-details>
            <div class="fr-text--sm">
              <strong>Application Cible: </strong>
              <a :href="`/applications/${row['Application Cible'].id}`" class="fr-link" data-testid="relation-target-link">
                {{ row["Application Cible"].label }}
              </a>
            </div>
          </template>
        </DsfrCard>
      </div>
    </div>
  </div>

  <!-- Modals -->
  <RelationModal
    mode="add"
    :opened="isAddRelationModalOpen"
    title="Ajouter une relation"
    :application-id="props.application.id"
    :application-label="props.application.label"
    :saving="isCreating"
    :successor-forbidden="successorForbidden"
    data-testid="relation-add-modal"
    @close="closeAddRelationModal"
    @add-relation="onAddRelation"
  />
  <RelationModal
    mode="edit"
    :opened="isEditRelationModalOpen"
    title="Modifier une relation"
    :relation="relationToEdit"
    :application-id="props.application.id"
    :application-label="props.application.label"
    data-testid="relation-edit-modal"
    @close="closeEditRelationModal"
    @update-relation="handleUpdateRelation"
  />
  <DeleteConfirmationModal
    :opened="showDeleteConfirmation"
    :error-message="deleteError"
    :is-submitting="isDeleting"
    item-name="les relations sélectionnées"
    data-testid="relation-delete-modal"
    @confirm="confirmDelete"
    @cancel="cancelDelete"
  />
</template>

<style scoped>
input[type="checkbox"] {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 2px solid var(--dsfr-border, #ccc);
}

.relation-card-list {
  display: flex;
  flex-direction: column;
}

.relation-type-tag {
  display: inline-block;
}
.main-buttons-row {
  display: flex;
  align-items: center;
  gap: 1rem;
  justify-content: flex-end;
}

.main-buttons-row > div {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
}

.main-buttons-row :deep(.fr-btns-group) {
  display: flex;
  flex-flow: row wrap;
  gap: 0.5rem;
  margin: 0;
  align-items: center;
}
.main-buttons-row :deep(.fr-btns-group > li) {
  padding: 0;
}
.main-buttons-row :deep(.fr-btns-group .fr-btn) {
  margin: 0;
}

@media (max-width: 48rem) {
  [data-testid="relations-header"] {
    gap: 1rem;
  }
  .main-buttons-row {
    flex-basis: 100%;
    justify-content: flex-start;
  }
}
</style>
