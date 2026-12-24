<script setup lang="ts">
import { onMounted, ref } from "vue";
import type { RoleTypeDetailDto, UpdateRoleTypeDto } from "@/client/types.gen";

const props = defineProps<{ role: RoleTypeDetailDto; saving?: boolean; error?: string }>();
const emit = defineEmits<{ submit: [body: UpdateRoleTypeDto]; cancel: [] }>();
const formEl = ref<HTMLFormElement | null>(null);
onMounted(() => formEl.value?.querySelector("input")?.focus());
const label = ref(props.role.label);
const description = ref(props.role.description ?? "");
function submit() {
  if (props.saving || !label.value.trim()) return;
  emit("submit", { label: label.value.trim(), description: description.value.trim() || null });
}
</script>

<template>
  <form ref="formEl" aria-label="Modifier le type de rôle" @submit.prevent="submit">
    <p>
      Code : <code>{{ role.code }}</code> (identifiant non modifiable)
    </p>
    <DsfrInputGroup v-model="label" label="Libellé (obligatoire)" label-visible required :maxlength="255" :disabled="saving" />
    <DsfrInputGroup v-model="description" label="Description" label-visible is-textarea :disabled="saving" />
    <p>Les permissions et les types d'acteurs associés sont conservés.</p>
    <p v-if="error" role="alert" class="fr-error-text">{{ error }}</p>
    <div class="fr-btns-group fr-btns-group--inline">
      <DsfrButton type="button" label="Annuler" secondary :disabled="saving" @click="emit('cancel')" />
      <DsfrButton type="submit" label="Enregistrer" :disabled="saving || !label.trim()" />
    </div>
  </form>
</template>
