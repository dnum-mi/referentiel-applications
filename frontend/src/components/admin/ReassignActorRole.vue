<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import type { ActorTypeDto, RoleReassignmentPreviewDto, RoleTypeSummaryDto } from "@/client/types.gen";

const props = defineProps<{ actorTypes: ActorTypeDto[] }>();
const emit = defineEmits<{ close: []; saved: [] }>();
const typeId = ref("");
const roleId = ref("");
const roles = ref<RoleTypeSummaryDto[]>([]);
const preview = ref<RoleReassignmentPreviewDto>();
const pending = ref(false);
const saving = ref(false);
const error = ref("");
const rolesFailed = ref(false);
const selectedType = computed(() => props.actorTypes.find((type) => type.id === typeId.value));
const typeOptions = computed(() => props.actorTypes.map((type) => ({ value: type.id, text: type.label })));
const roleOptions = computed(() =>
  roles.value
    .filter((role) => role.id !== selectedType.value?.roleTypeId)
    .map((role) => ({ value: role.id, text: `${role.label} (${role.code})` })),
);

async function loadRoles() {
  pending.value = true;
  rolesFailed.value = false;
  try {
    const res = await api.roleTypeControllerFindAll();
    if (!isApiSuccess(res) || !res.data) throw new Error("Failed to fetch role types");
    roles.value = res.data;
  } catch {
    rolesFailed.value = true;
  } finally {
    pending.value = false;
  }
}
onMounted(loadRoles);

function clearPreview() {
  preview.value = undefined;
  error.value = "";
}
function changeType() {
  roleId.value = "";
  clearPreview();
}

async function submit() {
  if (!typeId.value || !roleId.value || pending.value || saving.value) return;
  error.value = "";
  const path = { id: typeId.value };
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
  <DsfrModal opened title="Modifier le rôle d’un type d’acteur" @close="close">
    <form @submit.prevent="submit">
      <DsfrSelect
        v-model="typeId"
        label="Type d’acteur"
        :options="typeOptions"
        required
        :disabled="pending || saving"
        @update:model-value="changeType"
      />
      <DsfrSelect
        v-model="roleId"
        label="Nouveau rôle"
        :options="roleOptions"
        required
        :disabled="!typeId || pending || saving"
        @update:model-value="clearPreview"
      />
      <p v-if="rolesFailed" role="alert">
        Impossible de charger les rôles. <DsfrButton type="button" secondary @click="loadRoles">Réessayer</DsfrButton>
      </p>
      <p v-else-if="typeId && !pending && !roleOptions.length">Aucun autre rôle disponible.</p>
      <div v-if="preview" aria-live="polite">
        <p>
          {{ preview.currentRole }} → <strong>{{ preview.nextRole }}</strong>
        </p>
        <h3 class="fr-h6">Droits gagnés</h3>
        <ul v-if="preview.gains.length">
          <li v-for="gain in preview.gains" :key="gain">{{ gain }}</li>
        </ul>
        <p v-else>Aucun droit gagné.</p>
        <h3 class="fr-h6">Droits perdus</h3>
        <ul v-if="preview.losses.length">
          <li v-for="loss in preview.losses" :key="loss">{{ loss }}</li>
        </ul>
        <p v-else>Aucun droit perdu.</p>
        <h3 class="fr-h6">Affectations concernées</h3>
        <p v-if="selectedType?.isDefault">
          Ce type système définit aussi les droits des utilisateurs sans affectation sur une application.
        </p>
        <ul v-if="preview.applications.length">
          <li v-for="app in preview.applications" :key="app.id">
            {{ app.label }} — {{ app.assignments }} affectation{{ app.assignments > 1 ? "s" : "" }}
          </li>
        </ul>
        <p v-else>Aucune affectation à une application.</p>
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
