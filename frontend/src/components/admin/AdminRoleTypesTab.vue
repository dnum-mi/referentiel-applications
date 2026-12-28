<script setup lang="ts">
import { isApiSuccess } from "@/api/api-result";
import api from "@/api/index";
import type { CreateRoleTypeDto, RoleTypeDetailDto, RoleTypeSummaryDto, UpdateRoleTypeDto } from "@/client/types.gen";
import RefAppTable from "@/components/RefAppTable.vue";
import CreateRoleTypeForm from "@/components/admin/CreateRoleTypeForm.vue";
import EditRoleTypeForm from "@/components/admin/EditRoleTypeForm.vue";
import RolePermissionsTable from "@/components/admin/RolePermissionsTable.vue";
import { useSubmissionFocus } from "@/composables/use-submission-focus";
import { useToasterStore } from "@/stores/toasterStore";
import { backendErrorMessage } from "@/utils/api-error";
import { revealOnKeyboardFocus } from "@/utils/focus-target";
import type { TableColumn } from "@/types/table";
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

const toaster = useToasterStore();
const route = useRoute();
const router = useRouter();

const titleEl = ref<HTMLElement | null>(null);
const roleTypes = ref<RoleTypeSummaryDto[]>([]);
const isLoading = ref(false);
const hasLoadedOnce = ref(false);
const errorMessage = ref("");
let isTabActive = false;

const statusMessage = computed(() => {
  if (isLoading.value) return "Chargement des types de rôles…";
  if (!hasLoadedOnce.value || errorMessage.value) return "";
  if (roleTypes.value.length === 0) return "Aucun type de rôle enregistré.";
  return `${roleTypes.value.length} type${roleTypes.value.length > 1 ? "s" : ""} de rôle${roleTypes.value.length > 1 ? "s" : ""}.`;
});

const columns: TableColumn[] = [
  { field: "code", header: "Code", sortable: false },
  { field: "label", header: "Libellé", sortable: false },
  { field: "description", header: "Description", sortable: false },
  { field: "actorTypesCount", header: "Types d'acteurs associés", sortable: false },
  { field: "actions", header: "Actions", sortable: false, width: "16rem" },
];

let latestRequest = 0;

async function fetchRoleTypes() {
  const request = ++latestRequest;
  isLoading.value = true;
  errorMessage.value = "";
  try {
    const response = await api.roleTypeControllerFindAll();
    if (request !== latestRequest || !isTabActive) return;
    if (isApiSuccess(response) && response.data) {
      roleTypes.value = response.data;
      hasLoadedOnce.value = true;
    } else {
      throw new Error("Failed to fetch role types");
    }
  } catch (error) {
    if (request !== latestRequest || !isTabActive) return;
    console.error("Error fetching role types:", error);
    errorMessage.value = "Erreur lors du chargement des types de rôles.";
  } finally {
    if (request === latestRequest) {
      isLoading.value = false;
    }
  }
}

function retryFetchRoleTypes() {
  titleEl.value?.focus();
  void fetchRoleTypes();
}

// Modale de consultation du détail d'un type de rôle
const isDetailModalOpen = ref(false);
type RoleAction = "detail" | "edit" | "delete";
const modalMode = ref<RoleAction | "editFromDetail">("detail");
const isDeleting = ref(false);
const deleteError = ref("");
const deleteBlock = ref<"ROLE_TYPE_SYSTEM" | "ROLE_TYPE_IN_USE" | null>(null);
const conflictActorNames = ref<string[]>([]);
const systemProtection = "Ce rôle système est nécessaire au fonctionnement du référentiel et ne peut pas être supprimé.";
const inUseMessage = "Réaffectez les types d’acteurs suivants avant de supprimer ce rôle.";
const isDetailLoading = ref(false);
const isEditing = computed(() => modalMode.value === "edit" || modalMode.value === "editFromDetail");
const isSaving = ref(false);
const editError = ref("");
useSubmissionFocus(isSaving);
const detailError = ref("");
const selectedSummary = ref<RoleTypeSummaryDto | null>(null);
const selectedRole = ref<RoleTypeDetailDto | null>(null);
function actorName(actor: { label: string; code?: string | null }) {
  return actor.code ? `${actor.label} (${actor.code})` : actor.label;
}
const deleteState = computed(() => {
  const role = selectedRole.value;
  if (!role) return null;
  const actorNames = conflictActorNames.value.length ? conflictActorNames.value : role.actorTypes.map(actorName);
  const isSystem = role.isSystem || deleteBlock.value === "ROLE_TYPE_SYSTEM";
  let message = "";
  if (isSystem) message = systemProtection;
  else if (actorNames.length) message = inUseMessage;
  else if (deleteBlock.value === "ROLE_TYPE_IN_USE") message = "Un rattachement a empêché la suppression de ce rôle.";
  return { isSystem, actorNames, message };
});
const detailTriggerEl = ref<HTMLElement | null>(null);
const detailModalOrigin = {
  focus: () => {
    if (isTabActive) detailTriggerEl.value?.focus();
  },
};
useSubmissionFocus(isDetailLoading);
useSubmissionFocus(isDeleting);

const detailModalTitle = computed(() => {
  const role = selectedRole.value ?? selectedSummary.value;
  if (!role) return "Détail du type de rôle";
  if (modalMode.value === "delete") return `Supprimer le type de rôle ${role.label} (${role.code})`;
  if (isEditing.value) return `Modifier le type de rôle ${role.label} (${role.code})`;
  return `Type de rôle : ${role.label} (${role.code})`;
});

let latestDetailRequest = 0;

function modalTrigger(event?: MouseEvent) {
  const target = event?.currentTarget;
  if (!(target instanceof HTMLElement)) return titleEl.value;
  // Sur WebKit, un clic peut laisser le focus sur la ligne. Le DSFR mémorise la cible à l’ouverture.
  if (target.closest("tr") === document.activeElement) target.focus();
  return target;
}

function openPermissions(roleTypeId: string) {
  void router.push({ query: { tab: "tab-app-perms-matrix", roleTypeId } });
}

async function openDetailModal(summary: RoleTypeSummaryDto, trigger: HTMLElement | null, action: RoleAction = "detail") {
  modalMode.value = action;
  deleteError.value = "";
  deleteBlock.value = null;
  conflictActorNames.value = [];
  detailTriggerEl.value = trigger;
  editError.value = "";
  selectedSummary.value = summary;
  selectedRole.value = null;
  detailError.value = "";
  isDetailModalOpen.value = true;
  // Un rattachement peut avoir changé depuis le chargement de la liste, même si le compteur vaut zéro.
  await loadRoleDetail(summary.id);
}

async function loadRoleDetail(id: string) {
  const request = ++latestDetailRequest;
  isDetailLoading.value = true;
  detailError.value = "";
  try {
    const response = await api.roleTypeControllerFindOne({ path: { id } });
    if (request !== latestDetailRequest || !isTabActive || !isDetailModalOpen.value) return;
    if (isApiSuccess(response) && response.data) {
      selectedRole.value = response.data;
      const { actorTypesCount } = response.data;
      roleTypes.value = roleTypes.value.map((row) => (row.id === id ? { ...row, actorTypesCount } : row));
    } else {
      throw new Error("Failed to fetch role type detail");
    }
  } catch (error) {
    if (request !== latestDetailRequest || !isTabActive || !isDetailModalOpen.value) return;
    console.error("Error fetching role type detail:", error);
    detailError.value = "Erreur lors du chargement du détail du type de rôle.";
  } finally {
    if (request === latestDetailRequest) {
      isDetailLoading.value = false;
    }
  }
}

async function confirmDelete() {
  const role = selectedRole.value;
  if (!role || isDeleting.value) return;
  const request = latestDetailRequest;
  isDeleting.value = true;
  deleteError.value = "";
  try {
    const response = await api.roleTypeControllerRemove({ path: { id: role.id } });
    if (request !== latestDetailRequest) return;
    if (isApiSuccess(response)) {
      roleTypes.value = roleTypes.value.filter((row) => row.id !== role.id);
      detailTriggerEl.value = titleEl.value;
      isDeleting.value = false;
      closeDetailModal();
      toaster.addSuccessMessage("Type de rôle supprimé avec succès");
      await fetchRoleTypes();
      return;
    }
    const error = response.error;
    if (error?.code === "ROLE_TYPE_SYSTEM" || error?.code === "ROLE_TYPE_IN_USE") {
      const actors = error.params?.actorTypes;
      if (Array.isArray(actors)) {
        conflictActorNames.value = actors.filter((actor) => typeof actor?.label === "string").map(actorName);
      }
      deleteBlock.value = error.code;
      void fetchRoleTypes();
    } else {
      deleteError.value = backendErrorMessage(error, "Erreur lors de la suppression du type de rôle.");
    }
  } catch {
    if (request === latestDetailRequest) deleteError.value = "Erreur lors de la suppression du type de rôle.";
  } finally {
    if (request === latestDetailRequest) isDeleting.value = false;
  }
}

function closeDetailModal() {
  if (isDeleting.value) return;
  // Le lien de la matrice doit déclencher une nouvelle navigation à la prochaine consultation.
  if (route.query.tab === "tab-role-types" && route.query.roleTypeId) {
    void router.replace({ query: { ...route.query, tab: undefined, roleTypeId: undefined } });
  }
  latestDetailRequest++;
  isSaving.value = false;
  editError.value = "";
  isDetailLoading.value = false;
  isDetailModalOpen.value = false;
  selectedRole.value = null;
  selectedSummary.value = null;
  detailError.value = "";
  void nextTick(() => detailModalOrigin.focus());
}

async function finishEdit() {
  if (modalMode.value === "edit") return closeDetailModal();
  modalMode.value = "detail";
  editError.value = "";
  await nextTick();
  document.querySelector<HTMLElement>('[data-testid="role-type-edit-btn"]')?.focus();
}

async function handleEdit(body: UpdateRoleTypeDto) {
  if (isSaving.value || !selectedRole.value) return;
  const request = latestDetailRequest;
  const id = selectedRole.value.id;
  isSaving.value = true;
  editError.value = "";
  try {
    const response = await api.roleTypeControllerUpdate({ path: { id }, body });
    if (request !== latestDetailRequest || !isTabActive || !isDetailModalOpen.value) return;
    if (!isApiSuccess(response) || !response.data) throw new Error("Failed to update role type");
    selectedRole.value = response.data;
    selectedSummary.value = response.data;
    await finishEdit();
    toaster.addSuccessMessage("Type de rôle modifié avec succès");
    await fetchRoleTypes();
  } catch (error) {
    if (request !== latestDetailRequest || !isTabActive || !isDetailModalOpen.value) return;
    console.error("Error updating role type:", error);
    editError.value = "Erreur lors de la modification du type de rôle. Votre saisie est conservée.";
  } finally {
    if (request === latestDetailRequest) isSaving.value = false;
  }
}

// Modale de création d'un type de rôle (#3475)
const isCreateModalOpen = ref(false);
const isCreating = ref(false);
const createCodeError = ref("");
const createError = ref("");
const createTriggerEl = ref<HTMLElement | null>(null);
const createModalOrigin = {
  focus: () => {
    if (isTabActive) createTriggerEl.value?.focus();
  },
};
useSubmissionFocus(isCreating);

let latestCreateRequest = 0;

function openCreateModal(event?: MouseEvent) {
  createTriggerEl.value = modalTrigger(event);
  createCodeError.value = "";
  createError.value = "";
  isCreateModalOpen.value = true;
}

function closeCreateModal() {
  latestCreateRequest++;
  isCreating.value = false;
  isCreateModalOpen.value = false;
  createCodeError.value = "";
  createError.value = "";
  return nextTick(() => createModalOrigin.focus());
}

async function handleCreate(body: CreateRoleTypeDto) {
  if (isCreating.value) return;
  const request = ++latestCreateRequest;
  isCreating.value = true;
  createCodeError.value = "";
  createError.value = "";
  try {
    const response = await api.roleTypeControllerCreate({ body });
    if (request !== latestCreateRequest || !isTabActive || !isCreateModalOpen.value) return;
    if (isApiSuccess(response)) {
      toaster.addSuccessMessage("Type de rôle créé avec succès");
      await closeCreateModal();
      await fetchRoleTypes();
      return;
    }
    const status = (response as { response?: { status?: number } }).response?.status;
    const errorCode = (response.error as { code?: string } | undefined)?.code;
    if (status === 409 || errorCode === "DUPLICATE_ROLE_TYPE_CODE") {
      createCodeError.value = "Un type de rôle portant ce code existe déjà.";
    } else {
      createError.value = "Erreur lors de la création du type de rôle. Votre saisie est conservée.";
    }
  } catch (error) {
    if (request !== latestCreateRequest || !isTabActive || !isCreateModalOpen.value) return;
    console.error("Error creating role type:", error);
    createError.value = "Erreur lors de la création du type de rôle. Votre saisie est conservée.";
  } finally {
    if (request === latestCreateRequest) {
      isCreating.value = false;
    }
  }
}

function cancelPendingWork() {
  const hadOpenModal = isCreateModalOpen.value || isDetailModalOpen.value;
  isTabActive = false;
  isSaving.value = false;
  editError.value = "";
  latestRequest++;
  latestDetailRequest++;
  latestCreateRequest++;
  isDeleting.value = false;
  isLoading.value = false;
  isDetailLoading.value = false;
  isCreating.value = false;
  isCreateModalOpen.value = false;
  createCodeError.value = "";
  createError.value = "";
  isDetailModalOpen.value = false;
  selectedRole.value = null;
  selectedSummary.value = null;
  detailError.value = "";
  if (hadOpenModal && typeof document !== "undefined") {
    document.body.classList.remove("modal-open");
  }
}

async function activateTab() {
  isTabActive = true;
  await fetchRoleTypes();
  if (route.query.tab !== "tab-role-types") return;
  const requested = roleTypes.value.find((role) => role.id === route.query.roleTypeId);
  if (isTabActive && requested) {
    // Sans bouton déclencheur, le DSFR doit mémoriser le titre comme point de retour avant d’ouvrir la modale.
    titleEl.value?.focus();
    await openDetailModal(requested, titleEl.value);
  }
}

onDeactivated(cancelPendingWork);
onBeforeUnmount(cancelPendingWork);
onActivated(activateTab);
</script>

<template>
  <div>
    <div class="role-types-header fr-mb-2w">
      <div>
        <h2 ref="titleEl" tabindex="-1" class="fr-h1 fr-mb-1w" data-testid="admin-role-types-title">Types de rôles</h2>
        <p class="fr-mb-0">
          Types de rôles fonctionnels mutualisant la matrice des permissions applicatives entre un ou plusieurs types d'acteurs.
        </p>
      </div>
      <DsfrButton
        label="Créer un type de rôle"
        icon="ri-add-line"
        data-testid="admin-role-type-create-btn"
        @click="openCreateModal($event)"
      />
    </div>

    <div
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
      :class="errorMessage ? 'fr-alert fr-alert--error fr-mb-2w' : undefined"
      data-testid="admin-role-types-error"
    >
      <p v-if="errorMessage">{{ errorMessage }}</p>
      <DsfrButton v-if="errorMessage && !isLoading" size="sm" data-testid="admin-role-types-retry-btn" @click="retryFetchRoleTypes">
        Réessayer
      </DsfrButton>
    </div>

    <output class="fr-sr-only" aria-live="polite" aria-atomic="true" data-testid="admin-role-types-status">{{ statusMessage }}</output>

    <div v-if="isLoading && !hasLoadedOnce" class="fr-alert fr-alert--info" data-testid="admin-role-types-loading">
      <p>Chargement des types de rôles…</p>
    </div>

    <div v-else-if="hasLoadedOnce">
      <div v-if="roleTypes.length === 0" class="fr-card fr-p-3w" data-testid="admin-role-types-empty">
        <p class="fr-text--center fr-mb-0">Aucun type de rôle enregistré.</p>
      </div>

      <RefAppTable
        v-else
        :items="roleTypes"
        :columns="columns"
        data-key="id"
        :loading="isLoading"
        :paginator="false"
        data-testid="admin-role-types-table"
      >
        <template #body-code="{ data: row }">
          <code class="role-text" :data-testid="`role-type-code-${row.code}`">{{ row.code }}</code>
          <span v-if="row.isSystem" class="fr-badge fr-badge--sm fr-badge--info fr-badge--no-icon fr-ml-1w">Système</span>
        </template>

        <template #body-label="{ data: row }">
          <span class="role-text" :data-testid="`role-type-label-${row.code}`">{{ row.label }}</span>
        </template>

        <template #body-description="{ data: row }">
          <span class="role-text" :data-testid="`role-type-description-${row.code}`">{{ row.description || "—" }}</span>
        </template>

        <template #body-actorTypesCount="{ data: row }">
          <span :data-testid="`role-type-actor-count-${row.code}`">{{ row.actorTypesCount }}</span>
        </template>

        <template #body-actions="{ data: row }">
          <div class="role-actions" @focusin="revealOnKeyboardFocus">
            <strong aria-hidden="true" class="role-text fr-hidden-lg">{{ row.label }} ({{ row.code }})</strong>
            <DsfrButton
              label="Consulter"
              size="sm"
              secondary
              :data-testid="`admin-role-type-detail-btn-${row.code}`"
              :title="`Consulter le type de rôle ${row.label} (${row.code})`"
              :aria-label="`Consulter le type de rôle ${row.label} (${row.code})`"
              @click="openDetailModal(row, modalTrigger($event))"
            />
            <DsfrButton
              label="Modifier"
              size="sm"
              secondary
              :aria-label="`Modifier le type de rôle ${row.label} (${row.code})`"
              :data-testid="`admin-role-type-edit-btn-${row.code}`"
              @click="openDetailModal(row, modalTrigger($event), 'edit')"
            />
            <DsfrButton
              label="Permissions"
              size="sm"
              secondary
              :aria-label="`Modifier les permissions du type de rôle ${row.label} (${row.code})`"
              :data-testid="`admin-role-type-permissions-btn-${row.code}`"
              @click="openPermissions(row.id)"
            />
            <DsfrButton
              label="Supprimer"
              size="sm"
              secondary
              :aria-label="`Supprimer le type de rôle ${row.label} (${row.code})`"
              :data-testid="`admin-role-type-delete-btn-${row.code}`"
              @click="openDetailModal(row, modalTrigger($event), 'delete')"
            />
          </div>
        </template>
      </RefAppTable>
    </div>

    <Teleport to="body">
      <DsfrModal
        :opened="isDetailModalOpen"
        :origin="detailModalOrigin"
        size="lg"
        :title="detailModalTitle"
        data-testid="admin-role-type-detail-modal"
        @close="closeDetailModal"
      >
        <div
          role="alert"
          aria-live="assertive"
          aria-atomic="true"
          :class="detailError && !isDetailLoading ? 'fr-alert fr-alert--error fr-mb-2w' : undefined"
          data-testid="role-type-detail-error"
        >
          <template v-if="detailError && !isDetailLoading">
            <p>{{ detailError }}</p>
            <DsfrButton
              v-if="selectedSummary"
              size="sm"
              data-testid="role-type-detail-retry-btn"
              @click="loadRoleDetail(selectedSummary.id)"
            >
              Réessayer
            </DsfrButton>
          </template>
        </div>

        <div v-if="isDetailLoading" class="fr-alert fr-alert--info" data-testid="role-type-detail-loading">
          <p>Chargement du détail du type de rôle…</p>
        </div>

        <template v-else-if="modalMode === 'delete' && deleteState">
          <div role="alert">
            <p v-if="deleteError">{{ deleteError }}</p>
            <p v-if="deleteState.message">{{ deleteState.message }}</p>
            <p v-if="deleteState.isSystem && deleteState.actorNames.length">Types d’acteurs rattachés au rôle système</p>
            <ul v-if="deleteState.actorNames.length">
              <li v-for="(name, index) in deleteState.actorNames" :key="index">{{ name }}</li>
            </ul>
          </div>
          <template v-if="!deleteState.message">
            <p>La suppression de ce type de rôle et de sa matrice de permissions est définitive.</p>
            <DsfrButton secondary label="Annuler" :disabled="isDeleting" data-testid="delete-cancel-btn" @click="closeDetailModal" />
            <DsfrButton label="Confirmer" :disabled="isDeleting" data-testid="delete-confirm-btn" class="fr-ml-1w" @click="confirmDelete" />
          </template>
        </template>

        <EditRoleTypeForm
          v-else-if="selectedRole && isEditing"
          :role="selectedRole"
          :saving="isSaving"
          :error="editError"
          @submit="handleEdit"
          @cancel="finishEdit"
        />
        <template v-else-if="selectedRole">
          <DsfrButton data-testid="role-type-edit-btn" label="Modifier" secondary class="fr-mb-2w" @click="modalMode = 'editFromDetail'" />
          <dl class="role-type-detail-meta fr-mb-3w">
            <dt>Code</dt>
            <dd data-testid="role-type-detail-code">
              <code>{{ selectedRole.code }}</code>
              <span v-if="selectedRole.isSystem" class="fr-badge fr-badge--sm fr-badge--info fr-badge--no-icon fr-ml-1w"> Système </span>
            </dd>

            <dt>Libellé</dt>
            <dd data-testid="role-type-detail-label">{{ selectedRole.label }}</dd>

            <dt>Description</dt>
            <dd data-testid="role-type-detail-description">
              {{ selectedRole.description || "Aucune description renseignée." }}
            </dd>

            <dt>Types d'acteurs associés ({{ selectedRole.actorTypesCount }})</dt>
            <dd data-testid="role-type-detail-actor-types">
              <span v-if="selectedRole.actorTypes.length === 0">Aucun type d'acteur associé (rôle libre).</span>
              <ul v-else class="fr-mb-0 fr-pl-2w">
                <li v-for="actorType in selectedRole.actorTypes" :key="actorType.id">
                  {{ actorType.label
                  }}<template v-if="actorType.code">
                    (<code>{{ actorType.code }}</code
                    >)</template
                  >
                </li>
              </ul>
            </dd>
          </dl>

          <h3 class="fr-h6 fr-mb-1w">Permissions applicatives</h3>
          <RolePermissionsTable :permissions="selectedRole.permissions" />
          <DsfrButton label="Modifier les permissions" class="fr-mt-2w" data-testid="role-edit" @click="openPermissions(selectedRole.id)" />
        </template>
      </DsfrModal>

      <DsfrModal
        :opened="isCreateModalOpen"
        :origin="createModalOrigin"
        size="md"
        title="Créer un type de rôle"
        data-testid="admin-role-type-create-modal"
        @close="closeCreateModal"
      >
        <CreateRoleTypeForm
          v-if="isCreateModalOpen"
          :saving="isCreating"
          :code-error="createCodeError"
          :error="createError"
          @submit="handleCreate"
          @cancel="closeCreateModal"
        />
      </DsfrModal>
    </Teleport>
  </div>
</template>

<style scoped>
.role-types-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
}

.role-text {
  white-space: normal;
  overflow-wrap: anywhere;
}

.role-actions {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.5rem;
  scroll-margin: 4rem 0.5rem 0.5rem;
}

.role-actions strong {
  grid-column: 1 / -1;
}

.role-actions .fr-btn {
  width: 100%;
  justify-content: center;
}

.role-type-detail-meta {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.5rem 1.25rem;
}

.role-type-detail-meta dt {
  font-weight: 700;
}

.role-type-detail-meta dd {
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
