<script setup lang="ts">
defineProps<{
  id: string;
  label: string;
  context: string;
  disabled?: boolean;
}>();
const checked = defineModel<boolean>({ required: true });
</script>

<template>
  <div class="fr-toggle">
    <input
      :id="id"
      v-model="checked"
      class="fr-toggle__input"
      type="checkbox"
      role="switch"
      :disabled="disabled"
      :aria-label="`${label}, ${context}`"
    />
    <label :for="id" class="fr-toggle__label">{{ label }}</label>
  </div>
</template>

<style scoped>
.fr-toggle .fr-toggle__label {
  width: auto;
  font-size: 0.875rem;
  white-space: nowrap;
}
.fr-toggle .fr-toggle__label::before {
  margin-right: 0.5rem;
}
.fr-toggle input:disabled + label {
  color: var(--text-mention-grey);
}
.fr-toggle input[type="checkbox"]:disabled:checked + .fr-toggle__label::before {
  background: var(--text-mention-grey);
  height: 1.5rem;
}
.fr-toggle input:disabled:checked + .fr-toggle__label::after {
  box-shadow: inset 0 0 0 1px var(--text-mention-grey);
}
.fr-toggle input:focus-visible + label {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
</style>
