<script setup lang="ts">
import { isApiSuccess } from "@/api/api-result";
import api from "@/api";
import type {
  BusinessDivisionDto,
  CreateOrganizationDto,
  CreateOrganizationMaiaReferenceDto,
  OrganizationDto,
  OrganizationMaiaReferenceDto,
  OrganizationScopedAdminDto,
  PaginatedOrganizationMaiaReferenceDto,
  PatchOrganizationDto,
} from "@/client/types.gen";
import { useToasterStore } from "@/stores/toasterStore";
import { backendErrorMessage } from "@/utils/api-error";
import { computed, ref } from "vue";
import { useSubmissionFocus } from "@/composables/use-submission-focus";

const props = defineProps<{
  organization?: OrganizationDto;
}>();

const emit = defineEmits<{
  fetchOrganizations: [];
}>();

const toaster = useToasterStore();

const isEditModalOpen = ref(false);
const isDeleteModalOpen = ref(false);
const isSaving = ref(false);
useSubmissionFocus(isSaving);
const isDeleting = ref(false);
const errorMessage = ref("");
const isCreateMode = computed(() => !props.organization?.id);
const isAddingReference = ref(false);
const referencesErrorMessage = ref("");

const maiaReferences = ref<OrganizationMaiaReferenceDto[]>([]);
// Les périmètres doivent être réaffectés avant la suppression (#2800),
// afin de préserver les restrictions des administrateurs concernés.
const scopedAdmins = ref<OrganizationScopedAdminDto[]>([]);
const newMaiaReference = ref("");
const canAddReference = computed(() => !isCreateMode.value && !isAddingReference.value && !!newMaiaReference.value.trim());

// "" = aucune direction métier (détachement à l'enregistrement).
const selectedBusinessDivisionId = ref("");
const businessDivisions = ref<BusinessDivisionDto[]>([]);

const businessDivisionOptions = computed(() => [
  { value: "", text: "Aucune direction métier" },
  ...businessDivisions.value.map((division) => ({
    value: division.id,
    text: division.label,
  })),
]);

async function loadBusinessDivisions() {
  const response = await api.businessDivisionControllerFindAll({
    query: { pageSize: 0, sortBy: "label", order: "asc" },
  });

  if (!isApiSuccess(response) || !response.data) {
    businessDivisions.value = [];
    toaster.addErrorMessage("Erreur lors du chargement des directions métier");
    return;
  }
  businessDivisions.value = response.data.results;
}

function getInitialForm(): CreateOrganizationDto {
  return {
    path: props.organization?.path || "",
    sigle: props.organization?.sigle || "",
    url: props.organization?.url || "",
  };
}

const form = ref<CreateOrganizationDto>(getInitialForm());

async function loadMaiaReferences() {
  if (isCreateMode.value) {
    maiaReferences.value = [];
    return;
  }

  const response = await api.organizationMaiaReferencesControllerFindAll({
    query: { organizationId: props.organization!.id },
  });

  if (!isApiSuccess(response) || !response.data) {
    maiaReferences.value = [];
    toaster.addErrorMessage("Erreur lors du chargement des références MAIA");
    return;
  }
  maiaReferences.value = (response.data as PaginatedOrganizationMaiaReferenceDto).results;
}

function resetForm() {
  form.value = getInitialForm();
  errorMessage.value = "";
  referencesErrorMessage.value = "";
  newMaiaReference.value = "";
}

async function openEditModal() {
  await Promise.all([loadMaiaReferences(), loadBusinessDivisions()]);
  form.value = getInitialForm();
  selectedBusinessDivisionId.value = props.organization?.businessDivisionId || "";
  errorMessage.value = "";
  isEditModalOpen.value = true;
}

function closeEditModal() {
  isEditModalOpen.value = false;
  resetForm();
}

async function openDeleteModal() {
  const response = await api.organizationsControllerFindScopedAdmins({
    path: { id: props.organization!.id },
  });

  if (!isApiSuccess(response) || !response.data) {
    toaster.addErrorMessage("Erreur lors de la récupération des administrateurs de l'organisation");
    return;
  }

  scopedAdmins.value = response.data;
  isDeleteModalOpen.value = true;
}

function closeDeleteModal() {
  isDeleteModalOpen.value = false;
}

function toPayload(): CreateOrganizationDto | PatchOrganizationDto {
  return {
    path: form.value.path,
    sigle: form.value.sigle || undefined,
    url: form.value.url || undefined,
    businessDivisionId: selectedBusinessDivisionId.value || null,
  };
}

async function addMaiaReference() {
  if (!canAddReference.value) return;

  isAddingReference.value = true;
  referencesErrorMessage.value = "";

  const payload: CreateOrganizationMaiaReferenceDto = {
    maiaRef: newMaiaReference.value.trim(),
    organizationId: props.organization!.id,
  };

  try {
    const response = await api.organizationMaiaReferencesControllerCreate({
      body: payload,
    });

    if (!isApiSuccess(response)) {
      referencesErrorMessage.value =
        response.response?.status === 409 ? "Cette référence MAIA existe déjà" : "Erreur lors de l'ajout de la référence MAIA";
      return;
    }

    toaster.addSuccessMessage("Référence MAIA ajoutée avec succès");
    newMaiaReference.value = "";
    await loadMaiaReferences();
    emit("fetchOrganizations");
  } finally {
    isAddingReference.value = false;
  }
}

async function deleteMaiaReference(referenceId: string) {
  const response = await api.organizationMaiaReferencesControllerRemove({
    path: { id: referenceId },
  });

  if (!isApiSuccess(response)) {
    toaster.addErrorMessage("Erreur lors de la suppression de la référence MAIA");
    return;
  }

  toaster.addSuccessMessage("Référence MAIA supprimée avec succès");
  await loadMaiaReferences();
  emit("fetchOrganizations");
}

async function saveOrganization() {
  isSaving.value = true;
  errorMessage.value = "";

  try {
    const response = isCreateMode.value
      ? await api.organizationsControllerCreate({
          body: toPayload() as CreateOrganizationDto,
        })
      : await api.organizationsControllerUpdate({
          path: { id: props.organization!.id },
          body: toPayload() as PatchOrganizationDto,
        });

    if (isApiSuccess(response)) {
      toaster.addSuccessMessage(isCreateMode.value ? "Organisation créée avec succès" : "Organisation mise à jour avec succès");
      closeEditModal();
      emit("fetchOrganizations");
    } else {
      errorMessage.value = backendErrorMessage(response.error, "Erreur lors de la sauvegarde de l'organisation");
    }
  } finally {
    isSaving.value = false;
  }
}

async function deleteOrganization() {
  if (isCreateMode.value) {
    closeDeleteModal();
    return;
  }

  isDeleting.value = true;
  try {
    const response = await api.organizationsControllerDelete({
      path: { id: props.organization!.id },
    });

    if (isApiSuccess(response)) {
      toaster.addSuccessMessage("Organisation supprimée avec succès");
      closeDeleteModal();
      emit("fetchOrganizations");
    } else if (response.response?.status === 403) {
      toaster.addErrorMessage(backendErrorMessage(response.error, "Seul un administrateur global peut supprimer une organisation"));
    } else if (response.response?.status === 409) {
      toaster.addErrorMessage(
        backendErrorMessage(response.error) ??
          "Cette organisation possède des organisations filles ou définit un périmètre utilisateur : réaffectez les périmètres avant de la supprimer.",
      );
    } else {
      toaster.addErrorMessage("Erreur lors de la suppression de l'organisation");
    }
  } finally {
    isDeleting.value = false;
  }
}
</script>

<template>
  <DsfrButton
    v-if="isCreateMode"
    class="fr-btn--icon-left fr-icon-add-line"
    label="Créer une organisation"
    data-testid="admin-create-organization-btn"
    @click="openEditModal"
  />

  <div v-else class="button-row">
    <DsfrButton
      label="Modifier"
      title="Modifier l'organisation"
      aria-label="Modifier l'organisation"
      size="sm"
      secondary
      data-testid="admin-organization-edit-btn"
      @click="openEditModal"
    />
    <DsfrButton
      label="Supprimer"
      title="Supprimer l'organisation"
      aria-label="Supprimer l'organisation"
      size="sm"
      secondary
      data-testid="admin-organization-delete-btn"
      @click="openDeleteModal"
    />
  </div>

  <DsfrModal
    :opened="isEditModalOpen"
    :title="isCreateMode ? 'Créer une organisation' : 'Modifier une organisation'"
    :data-testid="isCreateMode ? 'admin-create-organization-modal' : 'admin-edit-organization-modal'"
    @close="closeEditModal"
  >
    <p class="fr-text--sm fr-mb-3w" data-testid="required-fields-hint">* = champs obligatoires</p>
    <DsfrInputGroup
      v-model="form.path"
      class="fr-mb-2w"
      label="Chemin"
      hint="Exemple: MI/DNUM"
      label-visible
      required
      :error-message="errorMessage"
      data-testid="organization-path"
    />

    <DsfrInputGroup v-model="form.sigle" class="fr-mb-2w" label="Sigle" hint="Optionnel" label-visible data-testid="organization-sigle" />

    <DsfrInputGroup v-model="form.url" class="fr-mb-2w" label="URL" hint="Optionnel" label-visible data-testid="organization-url" />

    <DsfrSelect
      v-model="selectedBusinessDivisionId"
      class="fr-mb-2w"
      :options="businessDivisionOptions"
      label="Direction métier"
      hint="Optionnel — direction métier rattachée à l'organisation"
      label-visible
      data-testid="organization-business-division-select"
    />

    <div v-if="!isCreateMode" class="fr-mt-3w">
      <h5 class="fr-h6 fr-mb-2w">Références MAIA</h5>

      <div class="fr-grid-row fr-grid-row--gutters fr-mb-2w">
        <div class="fr-col-12 fr-col-md-9">
          <DsfrInputGroup
            v-model="newMaiaReference"
            label="Ajouter une référence MAIA"
            label-visible
            hint="Exemple: MI/DNUM/SDID"
            :error-message="referencesErrorMessage"
            data-testid="organization-maia-reference-input"
          />
        </div>
        <div class="fr-col-12 fr-col-md-3 add-reference-btn-col">
          <DsfrButton
            label="Ajouter"
            title="Ajouter la référence MAIA"
            aria-label="Ajouter la référence MAIA"
            size="sm"
            :disabled="!canAddReference"
            data-testid="organization-maia-reference-add-btn"
            @click="addMaiaReference"
          />
        </div>
      </div>

      <div v-if="!maiaReferences.length" class="fr-text--sm">Aucune référence MAIA.</div>
      <ul v-else class="reference-list">
        <li v-for="reference in maiaReferences" :key="reference.id" class="reference-item">
          <span class="fr-badge fr-badge--sm fr-badge--blue-ecume">{{ reference.maiaRef }}</span>
          <DsfrButton
            label="Supprimer"
            title="Supprimer la référence MAIA"
            aria-label="Supprimer la référence MAIA"
            size="sm"
            secondary
            data-testid="organization-maia-reference-delete-btn"
            @click="deleteMaiaReference(reference.id)"
          />
        </li>
      </ul>
    </div>

    <template #footer>
      <DsfrButton
        label="Annuler"
        title="Annuler la modification"
        aria-label="Annuler la modification"
        secondary
        data-testid="admin-cancel-btn"
        @click="closeEditModal"
      />
      <DsfrButton
        label="Enregistrer"
        title="Enregistrer l'organisation"
        aria-label="Enregistrer l'organisation"
        :disabled="isSaving"
        data-testid="admin-save-organization-btn"
        @click="saveOrganization"
      />
    </template>
  </DsfrModal>

  <DsfrModal
    :opened="isDeleteModalOpen"
    title="Supprimer l'organisation"
    data-testid="admin-delete-organization-modal"
    @close="closeDeleteModal"
  >
    <DsfrAlert
      id="organization-delete-alert"
      title="Cette action est irréversible"
      :description="`Êtes-vous sûr de vouloir supprimer l'organisation : ${organization?.path} ?`"
      type="warning"
      class="fr-mb-3w alert-multiline"
      data-testid="organization-delete-alert"
    />

    <div v-if="scopedAdmins.length" data-testid="organization-delete-scoped-admins-alert">
      <DsfrAlert
        alert
        title="Des administrateurs ont cette organisation pour périmètre"
        description="Réaffectez leur périmètre à une autre organisation avant de supprimer celle-ci."
        type="error"
        class="fr-mb-2w alert-multiline"
      />
      <ul class="fr-mb-3w">
        <li v-for="admin in scopedAdmins" :key="admin.id" data-testid="organization-delete-scoped-admin-item">
          {{ admin.email }}
        </li>
      </ul>
    </div>

    <template #footer>
      <DsfrButton
        label="Annuler"
        title="Annuler la suppression"
        aria-label="Annuler la suppression"
        secondary
        data-testid="admin-delete-cancel-btn"
        @click="closeDeleteModal"
      />
      <DsfrButton
        label="Supprimer"
        title="Confirmer la suppression"
        aria-label="Supprimer l’organisation"
        danger
        :disabled="isDeleting || scopedAdmins.length > 0"
        data-testid="admin-delete-confirm-btn"
        @click="deleteOrganization"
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

.add-reference-btn-col {
  display: flex;
  align-items: flex-end;
}

.reference-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  list-style: none;
  margin: 0;
  padding: 0;
}

.reference-item {
  display: flex;
  gap: 0.75rem;
  align-items: center;
}
</style>
