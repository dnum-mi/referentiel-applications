<script setup lang="ts">
import { useRecordActions } from "./useRecordActions";
import { ref } from "vue";
import type { BusinessDivisionDto } from "@/client/types.gen";
import api from "@/api";

const props = defineProps<{
  businessDivision?: BusinessDivisionDto;
}>();

const emit = defineEmits<{
  fetchBusinessDivisions: [];
}>();

const { isSaving, isDeleting, isDeleteModalOpen, errorMessage, save, openDeleteModal, closeDeleteModal, deleteRecord } = useRecordActions({
  id: () => props.businessDivision?.id,
  remove: (id) => api.businessDivisionControllerRemove({ path: { id } }),
  closeEditor: closeEditModal,
  refresh: () => emit("fetchBusinessDivisions"),

  messages: {
    created: "Direction métier créée avec succès",
    updated: "Direction métier mise à jour avec succès",
    deleted: "Direction métier supprimée avec succès",
    saveFailed: "Erreur lors de la sauvegarde de la direction métier.",
    deleteFailed: "Erreur lors de la suppression de la direction métier",
    byStatus: { "409": "Une direction métier existe déjà avec ce nom.", "400": "Les informations saisies sont incorrectes." },
  },
});

const isEditModalOpen = ref(false);
const editingLabel = ref<string>("");

function openEditModal() {
  editingLabel.value = props.businessDivision?.label || "";
  errorMessage.value = "";
  isEditModalOpen.value = true;
}

function closeEditModal() {
  isEditModalOpen.value = false;
  errorMessage.value = "";
}

function saveBusinessDivision() {
  const label = editingLabel.value.trim();
  if (!label) {
    errorMessage.value = "Le nom de la direction métier est obligatoire.";
    return;
  }

  const body = { label };
  return save((id) => (id ? api.businessDivisionControllerUpdate({ path: { id }, body }) : api.businessDivisionControllerCreate({ body })));
}
</script>

<template>
  <DsfrButton
    v-if="!businessDivision?.id"
    class="fr-btn--icon-left fr-icon-add-line"
    label="Créer une direction métier"
    data-testid="admin-create-business-division-btn"
    title="Créer une nouvelle direction métier"
    aria-label="Créer une direction métier"
    @click="openEditModal"
  />

  <div v-else class="button-row">
    <DsfrButton
      label="Modifier"
      size="sm"
      secondary
      data-testid="admin-business-division-edit-btn"
      title="Modifier la direction métier"
      aria-label="Modifier la direction métier"
      @click="openEditModal"
    />
    <DsfrButton
      label="Supprimer"
      size="sm"
      secondary
      data-testid="admin-business-division-delete-btn"
      title="Supprimer la direction métier"
      aria-label="Supprimer la direction métier"
      @click="openDeleteModal"
    />
  </div>

  <DsfrModal
    :opened="isEditModalOpen"
    :title="!businessDivision?.id ? 'Créer une direction métier' : `Modifier la direction métier ${businessDivision?.label}`"
    :data-testid="!businessDivision?.id ? 'admin-create-business-division-modal' : 'admin-edit-business-division-modal'"
    @close="closeEditModal"
  >
    <p class="fr-text--sm fr-hint-text fr-mb-3w" style="white-space: normal">
      Une direction métier regroupe des organisations et des applications sous une même entité métier. Son nom doit être unique.
    </p>

    <DsfrAlert
      alert
      v-if="errorMessage"
      type="error"
      :description="errorMessage"
      small
      class="fr-mb-3w"
      data-testid="business-division-form-error"
    />

    <DsfrInputGroup
      v-model="editingLabel"
      class="fr-mb-3w"
      label="Nom de la direction métier"
      hint="Nom unique de la direction métier (ex. dgpn)"
      label-visible
      required
      data-testid="business-division-label"
    />

    <template #footer>
      <DsfrButtonGroup :inline-layout-when="true" :reverse="true">
        <li>
          <DsfrButton
            label="Annuler"
            secondary
            data-testid="admin-business-division-cancel-btn"
            title="Annuler"
            aria-label="Annuler"
            @click="closeEditModal"
          />
        </li>
        <li>
          <DsfrButton
            :label="isSaving ? 'Enregistrement…' : 'Enregistrer'"
            title="Enregistrer"
            aria-label="Enregistrer"
            :disabled="isSaving"
            data-testid="admin-business-division-save-btn"
            @click="saveBusinessDivision"
          />
        </li>
      </DsfrButtonGroup>
    </template>
  </DsfrModal>

  <DsfrModal
    :opened="isDeleteModalOpen"
    title="Supprimer la direction métier"
    data-testid="admin-delete-business-division-modal"
    @close="closeDeleteModal"
  >
    <DsfrAlert
      id="business-division-delete-alert"
      title="Cette action est irréversible"
      :description="`Êtes-vous sûr de vouloir supprimer la direction métier : ${businessDivision?.label} ? Les organisations et applications liées ne seront pas supprimées, seulement détachées.`"
      type="warning"
      class="fr-mb-3w alert-multiline"
      data-testid="business-division-delete-alert"
    />

    <template #footer>
      <DsfrButtonGroup :inline-layout-when="true" :reverse="true">
        <li>
          <DsfrButton
            label="Annuler"
            secondary
            data-testid="admin-business-division-delete-cancel-btn"
            title="Annuler la suppression"
            aria-label="Annuler la suppression"
            @click="closeDeleteModal"
          />
        </li>
        <li>
          <DsfrButton
            label="Supprimer"
            data-testid="admin-business-division-delete-confirm-btn"
            title="Confirmer la suppression"
            aria-label="Supprimer la direction métier"
            danger
            :disabled="isDeleting"
            @click="deleteRecord"
          />
        </li>
      </DsfrButtonGroup>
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
