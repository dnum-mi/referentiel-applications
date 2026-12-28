<script setup lang="ts">
import { computed, onActivated, onDeactivated, ref } from "vue";
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import type { ActorTypeDto, RoleTypeSummaryDto } from "@/client/types.gen";
import RefAppTable from "@/components/RefAppTable.vue";
import { useToasterStore } from "@/stores/toasterStore";
import type { TableColumn } from "@/types/table";
import ActorTypePermissions from "./ActorTypePermissions.vue";
import CreateActorTypeForm from "./CreateActorTypeForm.vue";
import ReassignActorRole from "./ReassignActorRole.vue";
import { duplicateRoleLabels, roleLabel } from "./role-permissions";

const toaster = useToasterStore();
const columns: TableColumn[] = [
  { field: "label", header: "Type d’acteur", sortable: false },
  { field: "role", header: "Rôle associé", sortable: false },
  { field: "actions", header: "Actions", sortable: false },
];
const types = ref<ActorTypeDto[]>([]);
const roles = ref<RoleTypeSummaryDto[]>([]);
const loading = ref(false);
const failed = ref(false);
const creating = ref(false);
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
    const [actors, summaries] = await Promise.all([
      api.actorTypeControllerFindAll({ query: { pageSize: 0, includeSystem: true } }),
      api.roleTypeControllerFindAll(),
    ]);
    if (id !== request) return;
    if (!isApiSuccess(actors) || !Array.isArray(actors.data?.results) || !isApiSuccess(summaries) || !Array.isArray(summaries.data)) {
      throw new Error("Rattachements indisponibles");
    }
    types.value = actors.data.results.sort((a, b) => a.label.localeCompare(b.label, "fr"));
    roles.value = summaries.data;
  } catch {
    if (id === request) failed.value = true;
  } finally {
    if (id === request) loading.value = false;
  }
}

function reload() {
  title.value?.focus();
  void load();
}

function saved() {
  toaster.addSuccessMessage(creating.value ? "Type d'acteur créé avec succès" : "Le rôle du type d’acteur a été modifié.");
  creating.value = false;
  reassigning.value = undefined;
  reload();
}

onActivated(load);
onDeactivated(() => {
  request++;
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
            label="Modifier le rôle"
            :aria-label="`Modifier le rôle de ${type.label}`"
            :data-testid="`actor-type-reassign-${type.id}`"
            @click="reassigning = type"
          />
        </div>
      </template>
    </RefAppTable>
    <DsfrModal :opened="creating" title="Ajouter un type d'acteur" data-testid="create-actor-type-modal" @close="creating = false">
      <CreateActorTypeForm v-if="creating" @created="saved" @cancel="creating = false" />
    </DsfrModal>
    <DsfrModal :opened="!!detail" :title="detail ? `Droits hérités de ${detail.label}` : 'Droits hérités'" @close="detail = undefined">
      <ActorTypePermissions v-if="detail" :key="detail.id" :actor-type-id="detail.id" :duplicate-labels="duplicates" />
    </DsfrModal>
    <ReassignActorRole v-if="reassigning" :actor-type="reassigning" :roles="roles" @close="reassigning = undefined" @saved="saved" />
  </section>
</template>

<style scoped>
.actor-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
</style>
