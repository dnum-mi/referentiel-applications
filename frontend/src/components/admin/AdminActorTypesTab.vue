<script setup lang="ts">
import { computed, nextTick, onActivated, onDeactivated, ref } from "vue";
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import type { ActorTypeDto, ManagedActorTypeDto, RoleTypeSummaryDto } from "@/client/types.gen";
import RefAppTable from "@/components/RefAppTable.vue";
import { useToasterStore } from "@/stores/toasterStore";
import type { TableColumn } from "@/types/table";
import { errorMessages } from "@/utils/api-error-messages";
import ActorTypeActionModal from "./ActorTypeActionModal.vue";
import ActorTypePermissions from "./ActorTypePermissions.vue";
import CreateActorTypeForm from "./CreateActorTypeForm.vue";
import TransferActors from "./TransferActors.vue";
import ReassignActorRole from "./ReassignActorRole.vue";
import { duplicateRoleLabels, roleLabel } from "./role-permissions";

const toaster = useToasterStore();
const columns: TableColumn[] = [
  { field: "label", header: "Type d’acteur", sortable: false },
  { field: "role", header: "Rôle associé", sortable: false },
  { field: "actorCount", header: "Affectations", sortable: false },
  { field: "actions", header: "Actions", sortable: false },
];
const types = ref<ManagedActorTypeDto[]>([]);
const roles = ref<RoleTypeSummaryDto[]>([]);
const loading = ref(false);
const failed = ref(false);
const creating = ref(false);
const action = ref<{ type: ManagedActorTypeDto; mode: "edit" | "delete" | "transfer" }>();
const detail = ref<ActorTypeDto>();
const reassigning = ref<ActorTypeDto>();
const title = ref<HTMLElement>();
let request = 0;

const duplicates = computed(() => duplicateRoleLabels(roles.value));
function currentRole(type: ActorTypeDto) {
  if (!type.roleTypeId) return "Matrice historique";
  const role = roles.value.find((role) => role.id === type.roleTypeId);
  return role ? roleLabel(role, duplicates.value) : "Rôle indisponible";
}

async function load() {
  const id = ++request;
  loading.value = true;
  failed.value = false;
  try {
    // Le profil système ne doit pas entrer dans le cache des types assignables aux acteurs.
    const [actors, summaries] = await Promise.all([api.actorTypeControllerManagedTypes(), api.roleTypeControllerFindAll()]);
    if (id !== request) return;
    if (!isApiSuccess(actors) || !Array.isArray(actors.data) || !isApiSuccess(summaries) || !Array.isArray(summaries.data)) {
      throw new Error("Rattachements indisponibles");
    }
    types.value = actors.data.sort((a, b) => a.label.localeCompare(b.label, "fr"));
    roles.value = summaries.data;
  } catch {
    if (id === request) failed.value = true;
  } finally {
    if (id === request) loading.value = false;
  }
}

function reload() {
  void nextTick(() => title.value?.focus());
  void load();
}

function saved(message: string) {
  toaster.addSuccessMessage(message);
  creating.value = false;
  action.value = undefined;
  reassigning.value = undefined;
  reload();
}

onActivated(load);
onDeactivated(() => {
  request++;
  action.value = undefined;
  creating.value = false;
  detail.value = undefined;
  reassigning.value = undefined;
});
</script>

<template>
  <section>
    <h2 ref="title" tabindex="-1" class="fr-h1 fr-mb-1w">Types d’acteurs</h2>
    <p>Chaque type d’acteur hérite des droits de son rôle. Changer son rôle conserve les affectations aux applications.</p>
    <DsfrButton
      label="Ajouter un type d'acteur"
      icon="ri-add-line"
      class="fr-mb-2w"
      data-testid="app-perms-create-actor-type-btn"
      @click="creating = true"
    />
    <output aria-live="polite">{{ loading ? "Chargement des types d’acteurs…" : "" }}</output>
    <div v-if="failed" role="alert">
      <p class="fr-error-text">Impossible d’actualiser les rattachements des types d’acteurs.</p>
      <DsfrButton label="Réessayer" @click="reload" />
    </div>
    <RefAppTable
      v-else-if="!loading"
      :items="types"
      :columns="columns"
      data-key="id"
      caption="Types d’acteurs et rôles associés"
      empty-message="Aucun type d’acteur enregistré."
      data-testid="admin-actor-types-table"
    >
      <template #body-label="{ data: type }">
        {{ type.label }}<span v-if="type.code"> ({{ type.code }})</span>
        <span v-if="type.isDefault" class="fr-badge fr-badge--sm">Système</span>
      </template>
      <template #body-role="{ data: type }">{{ currentRole(type) }}</template>
      <template #body-actions="{ data: type }">
        <div class="actor-actions">
          <DsfrButton
            secondary
            size="sm"
            label="Droits hérités"
            :aria-label="`Droits hérités de ${type.label}`"
            :data-testid="`actor-type-rights-${type.id}`"
            @click="detail = type"
          />
          <DsfrButton
            secondary
            size="sm"
            label="Modifier"
            :aria-label="`Modifier le type d’acteur ${type.label}`"
            :data-testid="`actor-type-edit-${type.id}`"
            @click="action = { type, mode: 'edit' }"
          />
          <DsfrButton
            secondary
            size="sm"
            label="Modifier le rôle"
            :aria-label="`Modifier le rôle de ${type.label}`"
            :data-testid="`actor-type-reassign-${type.id}`"
            @click="reassigning = type"
          />
          <DsfrButton
            v-if="!type.isDefault && type.actorCount > 0"
            secondary
            size="sm"
            label="Réaffecter"
            :aria-label="`Réaffecter les acteurs de ${type.label}`"
            @click="action = { type, mode: 'transfer' }"
          />
          <span v-if="type.isDefault" class="fr-text--sm fr-mb-0">{{ errorMessages.DEFAULT_ACTOR_TYPE_REQUIRED }}</span>
          <DsfrButton
            v-else
            secondary
            size="sm"
            label="Supprimer"
            :aria-label="`Supprimer le type d’acteur ${type.label}`"
            :data-testid="`actor-type-delete-${type.id}`"
            @click="action = { type, mode: 'delete' }"
          />
        </div>
      </template>
    </RefAppTable>
    <DsfrModal :opened="creating" title="Ajouter un type d'acteur" data-testid="create-actor-type-modal" @close="creating = false">
      <CreateActorTypeForm v-if="creating" @created="saved(`Type d'acteur créé avec succès`)" @cancel="creating = false" />
    </DsfrModal>
    <DsfrModal :opened="!!detail" :title="detail ? `Droits hérités de ${detail.label}` : 'Droits hérités'" @close="detail = undefined">
      <ActorTypePermissions v-if="detail" :key="detail.id" :actor-type-id="detail.id" :duplicate-labels="duplicates" />
    </DsfrModal>
    <TransferActors v-if="action?.mode === 'transfer'" :source="action.type" :types="types" @close="action = undefined" @saved="saved" />
    <ActorTypeActionModal
      v-else-if="action"
      :actor-type="action.type"
      :mode="action.mode"
      :role="currentRole(action.type)"
      @transfer="action.mode = 'transfer'"
      @close="action = undefined"
      @saved="saved"
    />
    <ReassignActorRole
      v-if="reassigning"
      :actor-type="reassigning"
      :roles="roles"
      @close="reassigning = undefined"
      @saved="saved('Le rôle du type d’acteur a été modifié.')"
    />
  </section>
</template>

<style scoped>
.actor-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
</style>
