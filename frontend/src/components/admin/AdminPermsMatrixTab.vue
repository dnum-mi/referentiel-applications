<script setup lang="ts">
import { onActivated, onDeactivated, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import RolePermissionsMatrix from "./RolePermissionsMatrix.vue";
import AppPermsMatrixHistory from "./AppPermsMatrixHistory.vue";

const route = useRoute();
const router = useRouter();
const historyOpen = ref(false);
const targetRoleId = ref<string>();

onActivated(() => {
  const { tab, roleTypeId, ...query } = route.query;
  if (tab === "tab-app-perms-matrix" && typeof roleTypeId === "string") {
    targetRoleId.value = roleTypeId;
    // Libérer le lien pour pouvoir revenir sur le même rôle depuis un autre onglet.
    void router.replace({ query: { ...query, tab } });
  }
});
onDeactivated(() => {
  historyOpen.value = false;
  targetRoleId.value = undefined;
});
</script>

<template>
  <RolePermissionsMatrix :target-role-id="targetRoleId">
    <template #actions>
      <DsfrButton
        secondary
        size="sm"
        label="Voir l’historique"
        aria-label="Voir l’historique des modifications de la matrice des permissions"
        data-testid="app-perms-history-btn"
        @click="historyOpen = true"
      />
    </template>
  </RolePermissionsMatrix>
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
