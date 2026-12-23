<script setup lang="ts">
type PermissionValue = "none" | "Read" | "Write";

const props = withDefaults(
  defineProps<{
    read?: boolean;
    write?: boolean;
    id: string;
    context?: string;
    permOrder?: PermissionValue[];
  }>(),
  {
    permOrder: () => ["none", "Read", "Write"] as PermissionValue[],
  },
);

const emit = defineEmits<{
  (e: "update:model-value", value: PermissionValue): void;
}>();

const permDict = {
  none: {
    label: "-",
    text: "Aucun droit (-)",
    class: "permission-none",
  },
  Read: {
    label: "RO",
    text: "Lecture seule (RO)",
    class: "permission-Read",
  },
  WriteOnly: {
    label: "W",
    text: "Écriture seule (W)",
    class: "permission-Write",
  },
  Write: {
    label: "RW",
    text: "Lecture et écriture (RW)",
    class: "permission-Write",
  },
};
const currentState = ref<PermissionValue | "WriteOnly">("none");

// Une écriture seule migrée est affichable, mais ne fait pas partie des choix proposés.
watch(
  [() => props.read, () => props.write],
  ([read, write]) => {
    if (write && !read) currentState.value = "WriteOnly";
    else {
      const value = write ? "Write" : read ? "Read" : "none";
      currentState.value = props.permOrder.includes(value) ? value : props.permOrder[0];
    }
  },
  { immediate: true },
);

const nextState = computed(() => {
  const index = currentState.value === "WriteOnly" ? -1 : props.permOrder.indexOf(currentState.value);
  return props.permOrder[(index + 1) % props.permOrder.length];
});
const toggleTitle = computed(
  () => `Sélection actuelle : ${permDict[currentState.value].text}, après activation : ${permDict[nextState.value].text}`,
);

function togglePermission() {
  currentState.value = nextState.value;
  emit("update:model-value", currentState.value);
}
</script>

<template>
  <!-- Assign class for feedback when clicked -->
  <DsfrButton
    class="toggle-permission"
    tertiary
    small
    :class="permDict[currentState].class"
    :title="toggleTitle"
    :aria-label="context ? `${context}, ${permDict[currentState].label}. ${toggleTitle}` : toggleTitle"
    data-testid="permission-toggle"
    :data-state="currentState"
    @click="togglePermission"
  >
    {{ permDict[currentState].label }}
  </DsfrButton>
</template>

<style scoped>
.fr-fieldset__element {
  margin-bottom: 0.5rem !important;
}

.toggle-permission {
  width: 3.7rem;
  color: var(--text-action-high-grey);
}

.permission-none {
  background-color: var(--background-action-low-red-marianne);
}
.permission-none:hover {
  background-color: var(--background-action-low-red-marianne-hover);
}
.permission-none:active {
  background-color: var(--background-active-red-marianne-hover);
}

.permission-Read {
  background-color: var(--background-action-low-blue-cumulus);
}
.permission-Read:hover {
  background-color: var(--background-action-low-blue-cumulus-hover);
}
.permission-Read:active {
  background-color: var(--background-action-low-blue-cumulus-active);
}

.permission-Write {
  background-color: var(--background-action-low-green-emeraude);
}
.permission-Write:hover {
  background-color: var(--background-action-low-green-emeraude-hover);
}
.permission-Write:active {
  background-color: var(--background-action-low-green-emeraude-active);
}
</style>
