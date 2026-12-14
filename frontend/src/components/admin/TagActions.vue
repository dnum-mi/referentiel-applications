<script setup lang="ts">
import { backendErrorMessage } from "@/utils/api-error";
import { useRecordActions } from "./useRecordActions";
import { ref, nextTick } from "vue";
import type { TagDto } from "@/client/types.gen";
import api from "@/api";

const props = defineProps<{
  tag?: TagDto;
}>();

const emit = defineEmits<{
  fetchTags: [];
}>();

const { isSaving, isDeleting, isDeleteModalOpen, errorMessage, save, openDeleteModal, closeDeleteModal, deleteRecord } = useRecordActions({
  id: () => props.tag?.id,
  remove: (id) => api.tagsControllerDelete({ path: { id } }),
  closeEditor: closeEditModal,
  refresh: () => emit("fetchTags"),
  describeError: backendErrorMessage,
  messages: {
    created: "Tag créé avec succès",
    updated: "Tag mis à jour avec succès",
    deleted: "Tag supprimé avec succès",
    saveFailed: "Erreur lors de la sauvegarde du tag",
    deleteFailed: "Erreur lors de la suppression du tag",
  },
});

const isEditModalOpen = ref(false);
const editingName = ref<string>("");
const tagInput = ref<{ $el?: HTMLElement } | null>(null);

function focusTagField(origin: Element | null) {
  return nextTick(() => {
    if (document.activeElement === document.body || document.activeElement === origin) {
      tagInput.value?.$el?.querySelector?.("input")?.focus();
    }
  });
}

function openEditModal() {
  editingName.value = props.tag?.name || "";
  errorMessage.value = "";
  isEditModalOpen.value = true;
}

function closeEditModal() {
  isEditModalOpen.value = false;
  editingName.value = "";
  errorMessage.value = "";
}

async function saveTag() {
  const focusOrigin = document.activeElement;

  const body = { name: editingName.value };
  const saved = await save((id) => (id ? api.tagsControllerUpdate({ path: { id }, body }) : api.tagsControllerCreate({ body })));
  if (saved === false) await focusTagField(focusOrigin);
}
</script>

<template>
  <DsfrButton
    v-if="!tag?.id"
    class="fr-btn--icon-left fr-icon-add-line"
    label="Créer un tag"
    data-testid="admin-create-tag-btn"
    title="Créer un nouveau tag"
    aria-label="Créer un tag"
    @click="openEditModal"
  />

  <div v-else class="button-row">
    <DsfrButton
      label="Modifier"
      size="sm"
      secondary
      data-testid="admin-tag-edit-btn"
      title="Modifier le tag"
      aria-label="Modifier le tag"
      @click="openEditModal"
    />
    <DsfrButton
      label="Supprimer"
      size="sm"
      secondary
      data-testid="admin-tag-delete-btn"
      title="Supprimer le tag"
      aria-label="Supprimer le tag"
      @click="openDeleteModal"
    />
  </div>

  <DsfrModal
    :opened="isEditModalOpen"
    :title="!tag?.id ? 'Créer un tag' : 'Modifier le tag'"
    :data-testid="!tag?.id ? 'admin-create-tag-modal' : 'admin-edit-tag-modal'"
    @close="closeEditModal"
  >
    <DsfrInputGroup
      ref="tagInput"
      v-model="editingName"
      class="fr-mb-2w"
      label="Nom du tag"
      hint="Les tags sont en minuscules et doivent contenir au moins 2 caractères"
      label-visible
      required
      :error-message="errorMessage"
      data-testid="tag-name"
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
        :disabled="isSaving"
        data-testid="admin-save-perms-btn"
        @click="saveTag"
      />
    </template>
  </DsfrModal>

  <DsfrModal :opened="isDeleteModalOpen" title="Supprimer le tag" data-testid="admin-delete-tag-modal" @close="closeDeleteModal">
    <DsfrAlert
      id="tag-delete-alert"
      title="Cette action est irréversible"
      :description="`Il sera retiré de toutes les applications liées. Êtes-vous sûr de vouloir supprimer le tag : ${tag?.name} ?`"
      type="warning"
      class="fr-mb-3w alert-multiline"
      data-testid="tag-delete-alert"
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
        aria-label="Supprimer le tag"
        danger
        :disabled="isDeleting"
        @click="deleteRecord"
      />
    </template>
  </DsfrModal>
</template>

<style scoped>
.truncate {
  display: inline-block;
  max-width: 60ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.button-row {
  display: flex;
  gap: 1rem;
}

.alert-multiline {
  white-space: normal;
  word-wrap: break-word;
}
</style>
