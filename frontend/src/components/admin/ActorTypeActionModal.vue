<script setup lang="ts">
import { computed, ref } from "vue";
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import type { ManagedActorTypeDto } from "@/client/types.gen";
import { useSubmissionFocus } from "@/composables/use-submission-focus";
import { backendErrorMessage } from "@/utils/api-error";

const props = defineProps<{ actorType: ManagedActorTypeDto; mode: "edit" | "delete"; role: string }>();
const emit = defineEmits<{ close: []; transfer: []; saved: [message: string] }>();
const deleting = props.mode === "delete";
const inUse = ref(deleting && props.actorType.actorCount > 0);
const label = ref(props.actorType.label);
const description = ref(props.actorType.description ?? "");
const saving = ref(false);
const error = ref("");
useSubmissionFocus(saving);

const warningTitle = computed(() => {
  const count = props.actorType.actorCount;
  if (!count) return "Ce type est encore utilisé";
  return `${count} affectation${count > 1 ? "s" : ""} en cours`;
});

function close() {
  if (!saving.value) emit("close");
}

async function submit() {
  if (inUse.value || saving.value || (!deleting && !label.value.trim())) return;
  saving.value = true;
  error.value = "";
  const path = { id: props.actorType.id };
  try {
    const result = await (deleting
      ? api.actorTypeControllerDelete({ path })
      : api.actorTypeControllerUpdate({ path, body: { label: label.value.trim(), description: description.value.trim() } }));
    if (deleting && result.error?.code === "ACTOR_TYPE_IN_USE") {
      inUse.value = true;
      return;
    }
    if (!isApiSuccess(result)) throw new Error("Actor type request failed", { cause: result.error });
    emit("saved", deleting ? "Le type d’acteur a été supprimé." : "Le type d’acteur a été modifié.");
  } catch (reason) {
    error.value = backendErrorMessage(
      reason,
      deleting ? "Impossible de supprimer ce type d’acteur." : "Impossible de modifier ce type d’acteur.",
    );
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <DsfrModal
    opened
    :title="inUse ? 'Supprimer le type d’acteur' : `${deleting ? 'Supprimer' : 'Modifier'} le type d’acteur ${actorType.label}`"
    @close="close"
  >
    <DsfrAlert v-if="inUse" alert type="warning" title-tag="h2" :title="warningTitle">
      <p>
        Pour supprimer le type <strong>{{ actorType.label }}</strong><span v-if="actorType.code"> ({{ actorType.code }})</span>, réaffectez
        d’abord les acteurs à un autre type.
      </p>
    </DsfrAlert>
    <form v-else @submit.prevent="submit">
      <p v-if="actorType.code">
        Code du type d’acteur <strong>{{ actorType.code }}</strong>
      </p>
      <template v-if="deleting">
        <p>Cette suppression est définitive. Les autres types d’acteurs et leurs droits seront conservés.</p>
        <p v-if="actorType.roleTypeId">
          Le rôle <strong>{{ role }}</strong> sera conservé.
        </p>
      </template>
      <template v-else>
        <DsfrInputGroup v-model="label" label="Libellé (obligatoire)" label-visible required :maxlength="255" :disabled="saving" />
        <DsfrInputGroup v-model="description" label="Description" label-visible is-textarea :disabled="saving" />
        <p>Les affectations et les droits sont conservés. Pour changer de rôle, utilisez « Modifier le rôle ».</p>
      </template>
      <p v-if="error" role="alert" class="fr-error-text">{{ error }}</p>
      <div class="fr-btns-group fr-btns-group--inline">
        <DsfrButton type="button" label="Annuler" secondary :disabled="saving" @click="close" />
        <DsfrButton
          type="submit"
          :label="deleting ? 'Confirmer la suppression' : 'Enregistrer'"
          :disabled="saving || (!deleting && !label.trim())"
        />
      </div>
    </form>
    <template v-if="inUse" #footer>
      <div class="fr-btns-group fr-btns-group--inline-sm fr-btns-group--right fr-btns-group--inline-reverse">
        <DsfrButton type="button" label="Réaffecter les acteurs" @click="emit('transfer')" />
        <DsfrButton type="button" label="Annuler" secondary @click="close" />
      </div>
    </template>
  </DsfrModal>
</template>
