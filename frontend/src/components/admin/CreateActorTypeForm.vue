<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import type { CreateActorTypeDto, RoleTypeDetailDto, RoleTypeSummaryDto } from "@/client/types.gen";
import { duplicateRoleLabels, roleLabel } from "./role-permissions";
import RolePermissionsTable from "./RolePermissionsTable.vue";
import { useSubmissionFocus } from "@/composables/use-submission-focus";

const emit = defineEmits<{ created: []; cancel: [] }>();
const form = ref<CreateActorTypeDto>({ code: "", label: "", description: "", roleTypeId: "" });
const roles = ref<RoleTypeSummaryDto[]>([]);
const selectedRole = ref<RoleTypeDetailDto | null>(null);
const loading = ref(false);
const loadingDetail = ref(false);
const saving = ref(false);
const loadError = ref("");
const detailError = ref("");
const error = ref("");
let active = true;
let detailRequest = 0;
useSubmissionFocus(saving);
const duplicates = computed(() => duplicateRoleLabels(roles.value));
const options = computed(() => roles.value.map((role) => ({ text: roleLabel(role, duplicates.value), value: role.id })));
const valid = computed(
  () => !!form.value.code?.trim() && !!form.value.label.trim() && selectedRole.value?.id === form.value.roleTypeId && !loadingDetail.value,
);

async function loadRoles() {
  loading.value = true;
  loadError.value = "";
  try {
    const response = await api.roleTypeControllerFindAll();
    if (!active) return;
    if (!isApiSuccess(response) || !response.data) throw new Error("Roles unavailable");
    roles.value = response.data;
  } catch {
    if (active) loadError.value = "Impossible de charger les types de rôles.";
  } finally {
    if (active) loading.value = false;
  }
}

async function loadRole() {
  const request = ++detailRequest;
  selectedRole.value = null;
  detailError.value = "";
  const id = form.value.roleTypeId;
  if (!id) {
    loadingDetail.value = false;
    return;
  }
  loadingDetail.value = true;
  try {
    const response = await api.roleTypeControllerFindOne({ path: { id } });
    if (!active || request !== detailRequest) return;
    if (!isApiSuccess(response) || !response.data) throw new Error("Role unavailable");
    selectedRole.value = response.data;
  } catch {
    if (active && request === detailRequest) detailError.value = "Impossible de charger les permissions du rôle sélectionné.";
  } finally {
    if (active && request === detailRequest) loadingDetail.value = false;
  }
}

async function submit() {
  if (saving.value || !valid.value) return;
  saving.value = true;
  error.value = "";
  try {
    const response = await api.actorTypeControllerCreate({
      body: {
        code: form.value.code?.trim(),
        label: form.value.label.trim(),
        description: form.value.description?.trim() || undefined,
        roleTypeId: form.value.roleTypeId,
      },
    });
    if (!active) return;
    if (!isApiSuccess(response)) throw new Error("Creation failed");
    emit("created");
  } catch {
    if (active) error.value = "Erreur lors de la création du type d'acteur. Vérifiez le rôle sélectionné. Votre saisie est conservée.";
  } finally {
    if (active) saving.value = false;
  }
}

onMounted(loadRoles);
onBeforeUnmount(() => {
  active = false;
  detailRequest++;
});
</script>

<template>
  <form aria-label="Créer un type d'acteur" @submit.prevent="submit">
    <p class="fr-text--sm">Les champs marqués d'un astérisque sont obligatoires.</p>
    <DsfrInputGroup v-model="form.code" label="Code" label-visible required :disabled="saving" data-testid="create-actor-type-code-input" />
    <DsfrInputGroup
      v-model="form.label"
      label="Libellé"
      label-visible
      required
      :disabled="saving"
      data-testid="create-actor-type-label-input"
    />
    <DsfrInputGroup
      v-model="form.description"
      label="Description"
      label-visible
      is-textarea
      :disabled="saving"
      data-testid="create-actor-type-description-input"
    />
    <div role="alert" aria-live="assertive" aria-atomic="true" data-testid="create-actor-type-load-error">
      <p v-if="loadError" class="fr-error-text">{{ loadError }}</p>
      <DsfrButton v-if="loadError" type="button" label="Réessayer le chargement des rôles" @click="loadRoles" />
    </div>
    <p v-if="!loading && !loadError && roles.length === 0">
      Aucun type de rôle disponible. Créez d'abord un rôle dans l'onglet Types de rôles.
    </p>
    <DsfrSelect
      v-model="form.roleTypeId"
      label="Type de rôle"
      default-unselected-text="Sélectionner un type de rôle"
      :options="options"
      required
      :disabled="saving || loading || !!loadError"
      data-testid="create-actor-type-role-select"
      @update:model-value="loadRole"
    />
    <output aria-live="polite">{{ loading ? "Chargement des rôles…" : loadingDetail ? "Chargement des permissions…" : "" }}</output>
    <div role="alert" aria-live="assertive" aria-atomic="true">
      <p v-if="detailError" class="fr-error-text">{{ detailError }}</p>
      <DsfrButton v-if="detailError" type="button" label="Réessayer le chargement des permissions" @click="loadRole" />
    </div>
    <section v-if="selectedRole" aria-label="Permissions héritées">
      <h3 class="fr-h6">Permissions héritées de {{ roleLabel(selectedRole, duplicates) }}</h3>
      <RolePermissionsTable :permissions="selectedRole.permissions" />
    </section>
    <p>Les permissions proviennent du rôle sélectionné. Aucune matrice propre au type d'acteur n'est créée.</p>
    <div role="alert" aria-live="assertive" aria-atomic="true" data-testid="create-actor-type-error">
      <p v-if="error" class="fr-error-text">{{ error }}</p>
    </div>
    <div class="fr-btns-group fr-btns-group--inline">
      <DsfrButton
        type="button"
        label="Annuler"
        secondary
        :disabled="saving"
        data-testid="create-actor-type-cancel-btn"
        @click="emit('cancel')"
      />
      <DsfrButton type="submit" label="Créer" :disabled="saving || !valid" data-testid="create-actor-type-submit-btn" />
    </div>
  </form>
</template>
