<script setup lang="ts">
import { ref, onDeactivated } from "vue";
import { useActorTypeStore } from "@/stores/actorTypeStore";
import { useToasterStore } from "@/stores/toasterStore";
import ReassignActorRole from "./ReassignActorRole.vue";
import CreateActorTypeForm from "./CreateActorTypeForm.vue";
import RolePermissionsMatrix from "./RolePermissionsMatrix.vue";
import AppPermsMatrixHistory from "./AppPermsMatrixHistory.vue";

const roleMatrix = ref<InstanceType<typeof RolePermissionsMatrix>>();
const actorTypeStore = useActorTypeStore();
const toaster = useToasterStore();
const creating = ref(false);
const reassigning = ref(false);
const historyOpen = ref(false);

onDeactivated(() => {
  historyOpen.value = false;
});

async function openReassignment() {
  if (await actorTypeStore.fetchAll(true)) reassigning.value = true;
  else toaster.addErrorMessage("Impossible de charger les types d’acteurs. Réessayez.");
}
function actorTypeSaved() {
  toaster.addSuccessMessage(creating.value ? "Type d'acteur créé avec succès" : "Le rôle du type d’acteur a été modifié.");
  creating.value = false;
  reassigning.value = false;
  roleMatrix.value?.load();
}
</script>

<template>
  <RolePermissionsMatrix ref="roleMatrix">
    <template #actions>
      <div class="actor-actions">
        <DsfrButton
          secondary
          size="sm"
          label="Modifier le rôle d’un type d’acteur"
          data-testid="app-perms-reassign-actor-type-btn"
          :disabled="actorTypeStore.isLoading"
          @click="openReassignment"
        />
        <DsfrButton
          secondary
          size="sm"
          label="Ajouter un type d'acteur"
          data-testid="app-perms-create-actor-type-btn"
          :disabled="actorTypeStore.isLoading"
          @click="creating = true"
        />
        <DsfrButton
          secondary
          size="sm"
          label="Voir l’historique"
          aria-label="Voir l’historique des modifications de la matrice des permissions"
          data-testid="app-perms-history-btn"
          @click="historyOpen = true"
        />
      </div>
    </template>
  </RolePermissionsMatrix>
  <ReassignActorRole v-if="reassigning" :actor-types="actorTypeStore.actorTypes" @close="reassigning = false" @saved="actorTypeSaved" />
  <DsfrModal :opened="creating" title="Ajouter un type d'acteur" data-testid="create-actor-type-modal" @close="creating = false">
    <CreateActorTypeForm v-if="creating" @created="actorTypeSaved" @cancel="creating = false" />
  </DsfrModal>
  <DsfrModal
    :opened="historyOpen"
    size="xl"
    title="Historique des modifications de la matrice des permissions"
    data-testid="app-perms-history-modal"
    @close="historyOpen = false"
  >
    <AppPermsMatrixHistory v-if="historyOpen" />
  </DsfrModal>
</template>

<style scoped>
.actor-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
</style>
