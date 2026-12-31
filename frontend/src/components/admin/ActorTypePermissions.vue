<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import type { InheritedPermissionsDto } from "@/client/types.gen";
import { roleLabel } from "./role-permissions";
import RolePermissionsTable from "./RolePermissionsTable.vue";

const props = defineProps<{ actorTypeId: string; fromMatrix?: boolean; duplicateLabels: ReadonlySet<string> }>();
const detail = ref<InheritedPermissionsDto | null>(null);
const error = ref("");
const loading = ref(false);
let active = true;
async function load() {
  loading.value = true;
  error.value = "";
  try {
    const response = await api.actorTypeControllerInheritedPermissions({ path: { id: props.actorTypeId } });
    if (!active) return;
    if (!isApiSuccess(response) || !response.data) throw new Error("Failed to fetch inherited actor type permissions");
    detail.value = response.data;
  } catch {
    if (active) error.value = "Impossible de charger les droits de ce type d’acteur.";
  } finally {
    if (active) loading.value = false;
  }
}
onMounted(load);
onBeforeUnmount(() => {
  active = false;
});
</script>

<template>
  <output aria-live="polite">{{ loading ? "Chargement des droits…" : "" }}</output>
  <div role="alert">
    <p v-if="error" class="fr-error-text">{{ error }}</p>
    <DsfrButton v-if="error" label="Réessayer" @click="load" />
  </div>
  <template v-if="detail">
    <p v-if="detail.role">
      Source : rôle
      <strong>{{ roleLabel(detail.role, duplicateLabels) }}</strong>. Ces droits sont hérités et consultables en lecture seule.
    </p>
    <p v-else>Source : matrice historique de ce type d’acteur, en attente de migration.</p>
    <RolePermissionsTable :permissions="detail.permissions" />
    <RouterLink
      v-if="detail.role && fromMatrix"
      :to="{ path: '/administration', query: { tab: 'tab-role-types', roleTypeId: detail.role.id } }"
      class="fr-link"
    >
      Paramétrer le rôle {{ roleLabel(detail.role, duplicateLabels) }}
    </RouterLink>
    <RouterLink
      v-else-if="detail.role"
      :to="{ path: '/administration', query: { tab: 'tab-app-perms-matrix', roleTypeId: detail.role.id } }"
      class="fr-link"
    >
      Voir le rôle {{ roleLabel(detail.role, duplicateLabels) }} dans la matrice des permissions
    </RouterLink>
  </template>
</template>
