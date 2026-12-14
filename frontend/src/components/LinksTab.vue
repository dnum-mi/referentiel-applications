<script setup lang="ts">
import { isApiSuccess } from "@/api/api-result";
import { Permission, type CreateLinkDto, type LinkDto, type UpdateLinkDto } from "@/client/types.gen";
import { linkTypesDict } from "@/constants/dictionary";
import useModal from "@/composables/use-modal";
import type { ApplicationWithPerms } from "@/models/Application";
import api from "@/api/index.js";
import { useToasterStore } from "@/stores/toasterStore.js";
import type { TableColumn } from "@/types/table";
import type { DsfrButtonProps } from "@gouvminint/vue-dsfr";
import { usePaginatedTable } from "@/composables/use-paginated-table";
import { backendErrorMessage } from "@/utils/api-error";
import { computed, onMounted, ref, watch, type ButtonHTMLAttributes } from "vue";
import LinkForm from "./form/LinkForm.vue";
import RefAppTable from "./RefAppTable.vue";
import { useAppPermission } from "@/composables/use-app-permission";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    application: ApplicationWithPerms;
    isMobile?: boolean;
  }>(),
  {
    isMobile: false,
  },
);

const linkModal = useModal<LinkDto>();
const {
  data: page,
  isLoading,
  errorMessage,
  firstIndex,
  itemsPerPage,
  onPage,
  refresh,
} = usePaginatedTable<LinkDto>(
  15,
  (query) => api.applicationLinksControllerFindAll({ path: { applicationId: props.application.id }, query }),
  "Erreur lors de la récupération des liens.",
);
const links = computed(() => page.value.results);
const toaster = useToasterStore();

const isSubmitting = ref(false);
const formError = ref("");
watch([linkModal.isModalOpen, linkModal.isCreateModalOpen], () => (formError.value = ""));
const linkToDelete = ref<string | null>(null);
const showDeleteConfirmation = ref(false);
const canEdit = useAppPermission(() => props.application.myPerms, [Permission.LINK_WRITE]);

const deleteError = ref("");
const getTypeLabel = (type: string) => (linkTypesDict as Record<string, string>)[type] || "Type inconnu";

const tableColumns: TableColumn[] = [
  { field: "lien", header: "Lien", sortable: false },
  { field: "description", header: "Description", sortable: false },
  { field: "typeDeLien", header: "Type de lien", sortable: false },
  { field: "actions", header: "Actions", sortable: false },
];

const rows = computed(() =>
  links.value.map((link) => ({
    id: link.id,
    lien: { label: link.link || "Lien vide", to: link.link },
    description: link.description || "Description vide",
    typeDeLien: getTypeLabel(link.type),
    actions: {
      edit: () => linkModal.openModal(link),
    },
  })),
);

async function createLink(newLink: CreateLinkDto) {
  formError.value = "";
  try {
    isSubmitting.value = true;
    const response = await api.applicationLinksControllerCreate({ path: { applicationId: props.application.id }, body: newLink });
    if (!isApiSuccess(response) || !response.data) {
      throw new Error("Erreur lors de la création du lien.");
    }
    toaster.addSuccessMessage("Lien créé avec succès !");
    linkModal.closeModal();
    await refresh();
  } catch {
    formError.value = "Erreur lors de la création du lien. Votre saisie est conservée.";
  } finally {
    isSubmitting.value = false;
  }
}

async function editLink(updatedLink: UpdateLinkDto) {
  formError.value = "";
  try {
    isSubmitting.value = true;
    const selectedItem = linkModal.selectedItem.value as LinkDto | null;
    if (!selectedItem?.id) {
      throw new Error("Aucun élément sélectionné pour la modification.");
    }
    // Filter to only include update fields (link, type, description)
    const updateDto: UpdateLinkDto = {
      link: updatedLink.link,
      type: updatedLink.type,
      description: updatedLink.description,
    };
    const response = await api.applicationLinksControllerUpdate({
      path: { applicationId: props.application.id, id: selectedItem.id },
      body: updateDto,
    });
    if (!isApiSuccess(response) || !response.data) {
      throw new Error("Erreur lors de la modification du lien.");
    }
    toaster.addSuccessMessage("Lien modifié avec succès !");
    linkModal.closeModal();
    await refresh();
  } catch {
    formError.value = "Erreur lors de la modification du lien. Votre saisie est conservée.";
  } finally {
    isSubmitting.value = false;
  }
}

async function confirmDelete() {
  if (isSubmitting.value || !linkToDelete.value) return;
  isSubmitting.value = true;
  deleteError.value = "";
  try {
    const result = await api.applicationLinksControllerDelete({
      path: { applicationId: props.application.id, id: linkToDelete.value },
    });
    if (!isApiSuccess(result)) {
      deleteError.value = backendErrorMessage(result.error, "Erreur lors de la suppression du lien.");
      return;
    }
    toaster.addSuccessMessage("Lien supprimé avec succès !");
    linkToDelete.value = null;
    showDeleteConfirmation.value = false;
    await refresh();
  } catch {
    deleteError.value = "Erreur lors de la suppression du lien.";
  } finally {
    isSubmitting.value = false;
  }
}

function requestDelete(linkId: string) {
  deleteError.value = "";
  linkToDelete.value = linkId;
  showDeleteConfirmation.value = true;
}

function cancelDelete() {
  if (isSubmitting.value) return;
  linkToDelete.value = null;
  showDeleteConfirmation.value = false;
}

function getCardButtons(link: LinkDto): (DsfrButtonProps & ButtonHTMLAttributes)[] {
  return [
    {
      label: "Modifier",
      icon: "fr-icon-edit-line",
      tertiary: true,
      size: "sm",
      disabled: !canEdit.value,
      title: "Modifier le lien",
      onClick: (event?: Event) => {
        event?.stopPropagation();
        linkModal.openModal(link);
      },
    },
    {
      label: "Supprimer",
      icon: "fr-icon-delete-line",
      tertiary: true,
      size: "sm",
      disabled: !canEdit.value,
      title: "Supprimer le lien",
      onClick: (event?: Event) => {
        event?.stopPropagation();
        requestDelete(link.id);
      },
    },
  ];
}

onMounted(refresh);
</script>

<template>
  <div class="fr-grid-row fr-grid-row--middle fr-mb-3w" v-bind="$attrs" data-testid="links-header">
    <div class="fr-col">
      <h3 class="fr-mb-0">Gestion des liens</h3>
    </div>
    <div class="fr-col-auto">
      <DsfrButton
        class="fr-btn--icon-left fr-icon-add-line"
        data-testid="link-add-btn"
        :disabled="!canEdit"
        @click="linkModal.openCreateModal()"
      >
        Ajouter un lien
      </DsfrButton>
    </div>
  </div>

  <div v-if="errorMessage" role="alert" data-testid="link-load-error" class="fr-mb-2w">
    <p class="fr-error-text">{{ errorMessage }}</p>
    <DsfrButton secondary @click="refresh">Réessayer le chargement des liens</DsfrButton>
  </div>
  <div v-if="!isLoading && links.length === 0 && !errorMessage" class="text-center" data-testid="links-empty">
    <p>Aucun lien enregistré.</p>
  </div>

  <div v-else-if="isLoading || links.length">
    <!-- #2864 : le chargement ne remplace le tableau qu'au premier affichage. Le démonter à chaque changement
         de page détruisait le bouton de pagination focalisé : le focus repartait sur l'en-tête du tableau. -->
    <AppLoader v-if="isLoading && rows.length === 0" data-testid="links-loader" />

    <div v-else>
      <template v-if="!props.isMobile">
        <RefAppTable
          :loading="isLoading"
          :items="rows"
          :columns="tableColumns"
          :paginator="true"
          :lazy="true"
          :rows="itemsPerPage"
          :first="firstIndex"
          :total-records="page.total"
          data-testid="links-table"
          @page="onPage"
        >
          <template #body-lien="{ data }">
            <a
              :href="data.lien.to"
              target="_blank"
              rel="noopener noreferrer"
              :title="`${data.lien.label} - nouvelle fenêtre`"
              data-testid="link-item"
              >{{ data.lien.label }}<span class="fr-sr-only"> - nouvelle fenêtre</span></a
            >
          </template>

          <template #body-typeDeLien="{ data }">
            <DsfrTag :label="data.typeDeLien" :title="data.typeDeLien" />
          </template>

          <template #body-actions="{ data }">
            <DsfrButton
              tertiary
              size="sm"
              icon="fr-icon-edit-line"
              :disabled="!canEdit"
              data-testid="link-edit-btn"
              title="Modifier le lien"
              aria-label="Modifier le lien"
              @click="data.actions.edit"
            >
              Modifier
            </DsfrButton>
            <DsfrButton
              tertiary
              size="sm"
              icon="fr-icon-delete-line"
              :disabled="!canEdit"
              data-testid="link-delete-btn"
              title="Supprimer le lien"
              aria-label="Supprimer le lien"
              @click="requestDelete(data.id)"
            >
              Supprimer
            </DsfrButton>
          </template>
        </RefAppTable>
      </template>

      <div v-else class="link-card-list">
        <DsfrCard
          v-for="link in links"
          :key="link.id"
          :title="link.description || 'Description vide'"
          :description="link.link"
          :link="link.link"
          :buttons="getCardButtons(link)"
          size="sm"
          :no-arrow="true"
          data-testid="link-card"
        >
          <template #end-details>
            <DsfrTag :label="getTypeLabel(link.type)" :title="getTypeLabel(link.type)" />
          </template>
        </DsfrCard>
      </div>
    </div>
  </div>

  <DsfrModal
    :opened="linkModal.isModalOpen.value || linkModal.isCreateModalOpen.value"
    :title="linkModal.isCreateModalOpen.value ? 'Ajouter un lien' : 'Modifier le lien'"
    data-testid="link-modal"
    @close="linkModal.closeModal"
  >
    <div role="alert" aria-live="assertive" aria-atomic="true" data-testid="link-form-error">
      <p v-if="formError" class="fr-error-text">{{ formError }}</p>
    </div>
    <LinkForm
      :initial-data="linkModal.selectedItem.value ?? undefined"
      :is-submitting="isSubmitting"
      data-testid="link-form"
      @submit="(formData) => (linkModal.selectedItem.value ? editLink(formData) : createLink(formData))"
      @cancel="linkModal.closeModal"
    />
  </DsfrModal>

  <DeleteConfirmationModal
    :opened="showDeleteConfirmation"
    :error-message="deleteError"
    :is-submitting="isSubmitting"
    item-name="le lien"
    data-testid="link-delete-modal"
    @confirm="confirmDelete"
    @cancel="cancelDelete"
  />
</template>

<style scoped>
.link-card-list {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.link-card-list ::v-deep(.fr-card__footer) {
  position: relative;
  z-index: 2;
}

.link-card-list ::v-deep(.fr-card__footer .fr-btn) {
  min-height: 32px;
  padding: 0.25rem 0.75rem;
  font-size: 0.875rem;
}

.link-card-list ::v-deep(.fr-card__footer .fr-btn__icon),
.link-card-list ::v-deep(.fr-card__footer .fr-icon) {
  margin-right: 0.4rem;
  vertical-align: middle;
}
</style>
