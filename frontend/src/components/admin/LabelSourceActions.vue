<script setup lang="ts">
import { useRecordActions } from "./useRecordActions";
import { ref } from "vue";
import type { LabelSourceDto } from "@/client/types.gen";
import api from "@/api";

const props = defineProps<{
  labelSource?: LabelSourceDto;
}>();

const emit = defineEmits<{
  fetchLabelSources: [];
}>();

const { isSaving, isDeleting, isDeleteModalOpen, errorMessage, save, openDeleteModal, closeDeleteModal, deleteRecord } = useRecordActions({
  id: () => props.labelSource?.id,
  remove: (id) => api.labelSourceControllerRemove({ path: { id } }),
  closeEditor: closeEditModal,
  refresh: () => emit("fetchLabelSources"),

  messages: {
    created: "Source créée avec succès",
    updated: "Source mise à jour avec succès",
    deleted: "Source supprimée avec succès",
    saveFailed: "Erreur lors de la sauvegarde de la source",
    deleteFailed: "Erreur lors de la suppression de la source",
    byStatus: { "400": "La valeur est incorrecte." },
  },
});

const isEditModalOpen = ref(false);
const editingSource = ref<string>("");

function openEditModal() {
  editingSource.value = props.labelSource?.source || "";
  errorMessage.value = "";
  isEditModalOpen.value = true;
}

function closeEditModal() {
  isEditModalOpen.value = false;
  editingSource.value = "";
  errorMessage.value = "";
}

function saveLabelSource() {
  const body = { source: editingSource.value };
  return save((id) => (id ? api.labelSourceControllerUpdate({ path: { id }, body }) : api.labelSourceControllerCreate({ body })));
}
</script>

<template>
  <DsfrButton
    v-if="!labelSource?.id"
    class="fr-btn--icon-left fr-icon-add-line"
    label="Créer une source"
    data-testid="admin-create-label-source-btn"
    title="Créer une nouvelle source"
    aria-label="Créer une source"
    @click="openEditModal"
  />

  <div v-else class="button-row">
    <DsfrButton
      label="Modifier"
      size="sm"
      secondary
      data-testid="admin-label-source-edit-btn"
      title="Modifier la source"
      aria-label="Modifier la source"
      @click="openEditModal"
    />
    <DsfrButton
      label="Supprimer"
      size="sm"
      secondary
      data-testid="admin-label-source-delete-btn"
      title="Supprimer la source"
      aria-label="Supprimer la source"
      @click="openDeleteModal"
    />
  </div>

  <DsfrModal
    :opened="isEditModalOpen"
    :title="!labelSource?.id ? 'Créer une source' : 'Modifier la source'"
    :data-testid="!labelSource?.id ? 'admin-create-label-source-modal' : 'admin-edit-label-source-modal'"
    @close="closeEditModal"
  >
    <DsfrInputGroup
      v-model="editingSource"
      class="fr-mb-2w"
      label="Valeur de la source"
      hint="Les sources sont en majuscules"
      label-visible
      required
      :error-message="errorMessage"
      data-testid="label-source-source"
    />

    <template #footer>
      <DsfrButton
        label="Annuler"
        secondary
        data-testid="admin-cancel-btn"
        title="Annuler la modification"
        aria-label="Annuler la modification"
        @click="closeEditModal"
      />
      <DsfrButton
        label="Enregistrer"
        title="Enregistrer les modifications"
        aria-label="Enregistrer les modifications"
        :disabled="isSaving || !editingSource.trim()"
        data-testid="admin-save-perms-btn"
        @click="saveLabelSource"
      />
    </template>
  </DsfrModal>

  <DsfrModal
    :opened="isDeleteModalOpen"
    title="Supprimer la source"
    data-testid="admin-delete-label-source-modal"
    @close="closeDeleteModal"
  >
    <DsfrAlert
      id="label-source-delete-alert"
      title="Cette action est irréversible"
      :description="`Cela concerne la source ainsi que tous ses noms alternatifs. Êtes-vous sûr de vouloir supprimer la source : ${labelSource?.source} ?`"
      type="warning"
      class="fr-mb-3w alert-multiline"
      data-testid="label-source-delete-alert"
    />

    <template #footer>
      <DsfrButton
        label="Annuler"
        secondary
        data-testid="admin-delete-cancel-btn"
        title="Annuler la suppression"
        aria-label="Annuler la suppression"
        @click="closeDeleteModal"
      />

      <DsfrButton
        label="Supprimer"
        data-testid="admin-delete-confirm-btn"
        title="Confirmer la suppression"
        aria-label="Supprimer la source"
        danger
        :disabled="isDeleting"
        @click="deleteRecord"
      />
    </template>
  </DsfrModal>
</template>

<style scoped>
.button-row {
  display: flex;
  gap: 1rem;
}
.alert-multiline {
  white-space: normal;
  word-wrap: break-word;
}
</style>
