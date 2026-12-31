<script setup lang="ts">
import { computed, ref } from "vue";
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import type { ActorTypeDto, RoleReassignmentPreviewDto, RoleTypeSummaryDto } from "@/client/types.gen";
import AssignmentImpact from "./AssignmentImpact.vue";
import { duplicateRoleLabels, roleLabel } from "./role-permissions";

const props = defineProps<{ actorType: ActorTypeDto; roles: RoleTypeSummaryDto[] }>();
const emit = defineEmits<{ close: []; saved: [] }>();
const roleId = ref("");
const preview = ref<RoleReassignmentPreviewDto>();
const pending = ref(false);
const saving = ref(false);
const error = ref("");
const duplicates = computed(() => duplicateRoleLabels(props.roles));
const roleOptions = computed(() =>
  props.roles
    .filter((role) => role.id !== props.actorType.roleTypeId)
    .map((role) => ({ value: role.id, text: roleLabel(role, duplicates.value) })),
);

function clearPreview() {
  preview.value = undefined;
  error.value = "";
}

async function submit() {
  if (!roleId.value || pending.value || saving.value) return;
  error.value = "";
  const path = { id: props.actorType.id };
  const body = { roleTypeId: roleId.value };
  if (!preview.value) {
    pending.value = true;
    try {
      const res = await api.actorTypeControllerPreviewRole({ path, body });
      if (!isApiSuccess(res) || !res.data) throw new Error("Failed to preview role reassignment");
      preview.value = res.data;
    } catch {
      error.value = "Impossible de charger l’aperçu. Vérifiez votre sélection et réessayez.";
    } finally {
      pending.value = false;
    }
    return;
  }
  saving.value = true;
  try {
    const res = await api.actorTypeControllerConfirmRole({ path, body: { ...body, revision: preview.value.revision } });
    if (!isApiSuccess(res)) throw new Error("Failed to confirm role reassignment");
    emit("saved");
  } catch {
    preview.value = undefined;
    error.value = "La modification n’a pas pu être confirmée. Rechargez l’aperçu pour vérifier les droits et les affectations.";
  } finally {
    saving.value = false;
  }
}
function close() {
  if (!saving.value) emit("close");
}
</script>

<template>
  <DsfrModal opened :title="`Modifier le rôle de ${actorType.label}`" @close="close">
    <form @submit.prevent="submit">
      <DsfrSelect
        v-model="roleId"
        label="Nouveau rôle"
        :options="roleOptions"
        required
        :disabled="pending || saving"
        @update:model-value="clearPreview"
      />
      <p v-if="!roleOptions.length">Aucun autre rôle disponible.</p>
      <div v-if="preview" aria-live="polite">
        <p>
          {{ roleLabel(preview.currentRole, duplicates) }} → <strong>{{ roleLabel(preview.nextRole, duplicates) }}</strong>
        </p>
        <AssignmentImpact :preview="preview" :is-default="actorType.isDefault" />
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="fr-btns-group fr-btns-group--inline">
        <DsfrButton type="button" secondary :disabled="saving" @click="close">Annuler</DsfrButton>
        <DsfrButton type="submit" :disabled="!roleId || pending || saving">{{
          preview ? "Confirmer le changement de rôle" : "Prévisualiser"
        }}</DsfrButton>
      </div>
    </form>
  </DsfrModal>
</template>
