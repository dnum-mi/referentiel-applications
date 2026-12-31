<script setup lang="ts">
import type { RoleReassignmentPreviewDto } from "@/client/types.gen";

defineProps<{ preview: Pick<RoleReassignmentPreviewDto, "gains" | "losses" | "applications">; isDefault?: boolean }>();
</script>

<template>
  <h2 class="fr-h6">Droits gagnés</h2>
  <ul v-if="preview.gains.length">
    <li v-for="gain in preview.gains" :key="gain">{{ gain }}</li>
  </ul>
  <p v-else>Aucun droit gagné.</p>
  <h2 class="fr-h6">Droits perdus</h2>
  <ul v-if="preview.losses.length">
    <li v-for="loss in preview.losses" :key="loss">{{ loss }}</li>
  </ul>
  <p v-else>Aucun droit perdu.</p>
  <h2 class="fr-h6">Affectations concernées</h2>
  <p v-if="isDefault">Ce type système définit aussi les droits des utilisateurs sans affectation sur une application.</p>
  <ul v-if="preview.applications.length">
    <li v-for="app in preview.applications" :key="app.id">
      {{ app.label }} — {{ app.assignments }} affectation{{ app.assignments > 1 ? "s" : "" }}
    </li>
  </ul>
  <p v-else>Aucune affectation à une application.</p>
</template>
