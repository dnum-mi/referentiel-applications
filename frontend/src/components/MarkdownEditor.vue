<script setup lang="ts">
import { ref, watch, computed, nextTick, useId } from "vue";
import { marked } from "marked";
import DOMPurify from "dompurify";

const props = defineProps<{
  modelValue: string;
  disabled: boolean;
  id?: string;
  required?: boolean;
  title?: string;
  ariaLabel?: string;
  describedby?: string;
  invalid?: boolean;
}>();
const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();
const editorId = useId();
const contentId = `markdown-content-${editorId}`;

const localValue = ref(props.modelValue);
watch(
  () => props.modelValue,
  (val) => (localValue.value = val),
);

const currentTab = ref<"edit" | "preview">("edit");
const textareaRef = ref<HTMLTextAreaElement | null>(null);

async function focus() {
  currentTab.value = "edit";
  await nextTick();
  textareaRef.value?.focus();
}

defineExpose({ focus });

const emitChange = () => emit("update:modelValue", localValue.value);

function wrapSelection(before: string, after: string) {
  const textarea = textareaRef.value;
  if (!textarea || props.disabled) return;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selected = localValue.value.slice(start, end);
  const newText = before + selected + after;
  localValue.value = localValue.value.slice(0, start) + newText + localValue.value.slice(end);
  emitChange();
  return nextTick(() => {
    textarea.focus();
    textarea.setSelectionRange(start + before.length, end + before.length);
  });
}

function insertAtStart(prefix: string) {
  const textarea = textareaRef.value;
  if (!textarea || props.disabled) return;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const lines = localValue.value.slice(start, end).split("\n");
  const newText = lines.map((line) => prefix + line).join("\n");
  localValue.value = localValue.value.slice(0, start) + newText + localValue.value.slice(end);
  emitChange();
  return nextTick(() => {
    textarea.focus();
    textarea.setSelectionRange(start, start + newText.length);
  });
}

function insertAtCursor(text: string) {
  const textarea = textareaRef.value;
  if (!textarea || props.disabled) return;
  const start = textarea.selectionStart;
  localValue.value = localValue.value.slice(0, start) + text + localValue.value.slice(start);
  emitChange();
  return nextTick(() => {
    textarea.focus();
    textarea.setSelectionRange(start + text.length, start + text.length);
  });
}

function insertLink() {
  return wrapSelection("[texte du lien]", "(https://example.com)");
}

function insertTable() {
  const table = "\n| Colonne 1 | Colonne 2 |\n|-----------|-----------|\n| Valeur 1  | Valeur 2  |\n";
  return insertAtCursor(table);
}

function handleKeydown(event: KeyboardEvent) {
  const start = (event.currentTarget as HTMLTextAreaElement).selectionStart;

  // Tab et Maj+Tab conservent toujours la navigation native, même avec une sélection.
  if (event.key === "Tab") return;

  if (event.key === "Enter") {
    const before = localValue.value.slice(0, start);
    const lastLine = before.slice(before.lastIndexOf("\n") + 1);

    if (/^(?:\s*[-*+]|\d+\.\s?)$/.test(lastLine)) {
      event.preventDefault();
      const indent = lastLine.slice(0, lastLine.length - lastLine.trimStart().length);
      return insertAtCursor(`\n${indent}`);
    }

    const bulletMatch = /^(\s*)[-*+]\s/.exec(lastLine);
    if (bulletMatch) {
      event.preventDefault();
      const indent = bulletMatch[1];
      return insertAtCursor(`\n${indent}- `);
    }

    const numberMatch = /^(\s*)(\d+)\.\s/.exec(lastLine);
    if (numberMatch) {
      event.preventDefault();
      const indent = numberMatch[1];
      const nextNumber = Number(numberMatch[2]) + 1;
      return insertAtCursor(`\n${indent}${nextNumber}. `);
    }
  }
}

const tabs = [
  { title: "éditer", value: "edit", icon: "edit-line" },
  { title: "aperçu", value: "preview", icon: "eye-line" },
] as const;

const toolbarActions = [
  { title: "Gras", icon: "bold", handler: () => wrapSelection("**", "**") },
  { title: "Italique", icon: "italic", handler: () => wrapSelection("*", "*") },
  { title: "Titre H1", icon: "h-1", handler: () => insertAtStart("#") },
  { title: "Liste à puces", icon: "list-unordered", handler: () => insertAtStart("- ") },
  { title: "Liste numérotée", icon: "list-ordered", handler: () => insertAtStart("1. ") },
  { title: "Code", icon: "code-box-line", handler: () => wrapSelection("\n```\n", "\n```\n") },
  { title: "Citation", icon: "quote-line", handler: () => insertAtStart("> ") },
  { title: "Lien", icon: "link", handler: insertLink },
  { title: "Tableau", icon: "table-line", handler: insertTable },
];

const renderedHtml = computed(() => DOMPurify.sanitize(marked.parse(localValue.value, { async: false })));
</script>

<template>
  <div class="markdown-editor" data-testid="markdown-editor">
    <div class="editor-container">
      <div class="tab-column" role="group" aria-label="Affichage de l'éditeur">
        <button
          v-for="tab in tabs"
          :key="tab.value"
          :data-testid="`markdown-tab-${tab.value}`"
          :title="tab.title"
          type="button"
          class="icon-button"
          :class="{ active: currentTab === tab.value }"
          :aria-pressed="currentTab === tab.value"
          :aria-controls="contentId"
          @click="currentTab = tab.value"
        >
          <i :class="`fr-icon-${tab.icon}`" aria-hidden="true" />
          <span class="fr-sr-only">{{ tab.value === "edit" ? "Éditer le texte en format markdown" : "Visualiser l'aperçu" }}</span>
        </button>
      </div>

      <div :id="contentId" class="main">
        <textarea
          v-if="currentTab === 'edit'"
          ref="textareaRef"
          :id="id"
          v-model="localValue"
          class="editor fr-input"
          :disabled
          :required="required"
          :aria-required="required ? true : undefined"
          :aria-label="ariaLabel"
          :aria-describedby="describedby"
          :aria-invalid="invalid ? true : undefined"
          :title="title || ariaLabel"
          rows="10"
          data-testid="markdown-textarea"
          @input="emitChange"
          @keydown="handleKeydown"
        />
        <!-- eslint-disable-next-line vue/no-v-html -- renderedHtml est sanitizé par DOMPurify ci-dessus -->
        <div v-else v-use-mermaid class="preview" data-testid="markdown-preview" v-html="renderedHtml" />
      </div>

      <div class="toolbar" role="group" aria-label="Mise en forme du texte">
        <button
          v-for="(action, index) in toolbarActions"
          :key="index"
          :data-testid="`markdown-toolbar-${index}`"
          type="button"
          class="icon-button"
          :title="action.title"
          :disabled="disabled"
          @click="action.handler"
        >
          <i :class="`fr-icon-${action.icon}`" aria-hidden="true" />
          <span class="fr-sr-only">{{ action.title }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.markdown-editor {
  display: flex;
  flex-direction: column;
}
.editor-container {
  display: flex;
  border: 1px solid var(--border-default-grey);
  border-radius: 4px;
  min-height: 250px;
}
.tab-column {
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--border-default-grey);
  padding: 0.5rem;
  gap: 0.5rem;
}
.main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.editor,
.preview {
  flex: 1;
  padding: 1rem;
  border: none;
  font-family: monospace;
  font-size: 0.95rem;
}

.toolbar {
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--border-default-grey);
}

.icon-button {
  background: none;
  border: none;
  padding: 0.6rem;
  font-size: 1rem;
  cursor: pointer;
  color: var(--text-default-grey);
}

.icon-button:focus-visible {
  outline: 2px solid var(--border-plain-blue-france);
  outline-offset: 2px;
}
.icon-button:hover:enabled {
  background: var(--background-default-grey-hover);
}

.icon-button.active {
  background: var(--background-action-low-blue-france);
  color: var(--text-action-high-blue-france);
  box-shadow: inset 0 0 0 2px var(--border-active-blue-france);
  border-radius: 8px;
  transform: translateY(2px) scale(0.97);
  transition:
    background 0.1s,
    box-shadow 0.1s,
    transform 0.1s;
}

.icon-button.active i {
  color: inherit;
}

.icon-button:active:enabled {
  background: var(--background-action-low-blue-france-active);
  transform: translateY(3px) scale(0.96);
}

@media (prefers-reduced-motion: reduce) {
  .icon-button.active,
  .icon-button:active:enabled {
    transform: none;
    transition: none;
  }
}
</style>
