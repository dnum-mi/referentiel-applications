<script setup lang="ts">
import { ref } from "vue";

const props = defineProps<{ saving?: boolean; codeError?: string; error?: string }>();
const emit = defineEmits<{
  submit: [body: { code: string; label: string; description?: string }];
  cancel: [];
}>();

const code = ref("");
const label = ref("");
const description = ref("");

function submit() {
  if (props.saving || !code.value.trim() || !label.value.trim()) return;
  emit("submit", { code: code.value.trim(), label: label.value.trim(), description: description.value.trim() || undefined });
}
</script>

<template>
  <form aria-label="Créer un type de rôle" @submit.prevent="submit">
    <DsfrInputGroup v-model="code" label="Code (obligatoire)" label-visible required :error-message="codeError" />
    <DsfrInputGroup v-model="label" label="Libellé (obligatoire)" label-visible required />
    <DsfrInputGroup v-model="description" label="Description" label-visible is-textarea />
    <p>Les permissions sont initialisées sans droit supplémentaire.</p>
    <p v-if="error" role="alert" class="fr-error-text">{{ error }}</p>
    <div class="fr-btns-group fr-btns-group--inline">
      <DsfrButton type="button" label="Annuler" secondary :disabled="saving" @click="emit('cancel')" />
      <DsfrButton type="submit" label="Créer le rôle" :disabled="saving || !code.trim() || !label.trim()" />
    </div>
  </form>
</template>
