<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import type { ActorTransferPreviewDto, ManagedActorTypeDto } from "@/client/types.gen";
import { useSubmissionFocus } from "@/composables/use-submission-focus";
import { backendErrorMessage } from "@/utils/api-error";
import AssignmentImpact from "./AssignmentImpact.vue";

const props = defineProps<{ source: ManagedActorTypeDto; types: ManagedActorTypeDto[] }>();
const emit = defineEmits<{ close: []; saved: [message: string] }>();
const targetTypeId = ref("");
const deleteSource = ref(false);
const busy = ref(false);
const error = ref("");
const preview = ref<ActorTransferPreviewDto>();
const summary = ref<HTMLElement>();
useSubmissionFocus(busy);

const options = computed(() =>
  props.types
    .filter((type) => !type.isDefault && type.id !== props.source.id)
    .map((type) => ({ text: `${type.label} (${type.code || type.id})`, value: type.id })),
);

watch([targetTypeId, deleteSource], () => {
  preview.value = undefined;
  error.value = "";
});

function close() {
  if (!busy.value || !preview.value) emit("close");
}

async function submit() {
  if (busy.value || !targetTypeId.value || preview.value?.conflicts.length) return;
  const path = { id: props.source.id };
  const body = { targetTypeId: targetTypeId.value, deleteSource: deleteSource.value };
  busy.value = true;
  error.value = "";
  try {
    if (!preview.value) {
      const result = await api.actorTypeControllerPreviewTransfer({ path, body });
      if (!isApiSuccess(result) || !result.data) throw new Error("Preview failed", { cause: result.error });
      preview.value = result.data;
      await nextTick();
      summary.value?.focus();
      return;
    }
    const result = await api.actorTypeControllerConfirmTransfer({ path, body: { ...body, revision: preview.value.revision } });
    if (!isApiSuccess(result)) throw new Error("Transfer failed", { cause: result.error });
    emit(
      "saved",
      deleteSource.value ? "Acteurs réaffectés et type d’origine supprimé." : "Acteurs réaffectés. Le type d’origine est conservé.",
    );
  } catch (reason) {
    error.value = backendErrorMessage(
      reason,
      preview.value
        ? "Confirmation impossible. Vérifiez les affectations avant de réessayer."
        : "Impossible de charger l’aperçu. Réessayez.",
    );
    preview.value = undefined;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DsfrModal opened size="lg" :title="`Réaffecter les acteurs de ${source.label}`" @close="close">
    <form @submit.prevent="submit">
      <DsfrSelect v-model="targetTypeId" label="Type d’acteur de destination" required :disabled="busy" :options="options" />
      <p v-if="!options.length">Créez un autre type d’acteur pour pouvoir réaffecter ces acteurs.</p>
      <DsfrCheckbox
        v-model="deleteSource"
        name="deleteSource"
        :value="true"
        :disabled="busy"
        label="Supprimer le type d’origine après la réaffectation"
      />
      <output aria-live="polite">{{ busy ? "Traitement en cours…" : "" }}</output>
      <section v-if="preview" ref="summary" tabindex="-1" aria-label="Aperçu de la réaffectation">
        <p>
          {{ preview.source }} → <strong>{{ preview.target }}</strong>
        </p>
        <dl class="transfer-summary">
          <div>
            <dt>Affectations</dt>
            <dd>{{ preview.individuals + preview.groups }}</dd>
          </div>
          <div>
            <dt>Acteurs individuels</dt>
            <dd>{{ preview.individuals }}</dd>
          </div>
          <div>
            <dt>Groupes</dt>
            <dd>{{ preview.groups }}</dd>
          </div>
          <div>
            <dt>Applications</dt>
            <dd>{{ preview.applications.length }}</dd>
          </div>
        </dl>
        <p v-if="preview.withoutApplication">Affectations sans application incluses dans le transfert : {{ preview.withoutApplication }}</p>
        <p v-if="preview.conflicts.length" role="alert" class="fr-error-text">
          Réaffectation bloquée. Corrigez les doublons dans « Gestion des acteurs » pour les applications suivantes :
          {{ preview.conflicts.join(", ") }}.
        </p>
        <p>Les écarts portent sur les droits hérités du type. Un acteur peut conserver des droits par d’autres affectations.</p>
        <AssignmentImpact :preview="preview" />
        <p v-if="deleteSource" class="fr-text--bold">Le type {{ preview.source }} sera supprimé définitivement. Son rôle sera conservé.</p>
      </section>
      <p v-if="error" role="alert" class="fr-error-text">{{ error }}</p>
      <div class="fr-btns-group fr-btns-group--inline">
        <DsfrButton type="button" secondary label="Annuler" :disabled="busy && !!preview" @click="close" />
        <DsfrButton
          type="submit"
          :disabled="busy || !targetTypeId || !!preview?.conflicts.length"
          :label="!preview ? 'Prévisualiser' : deleteSource ? 'Réaffecter et supprimer le type' : 'Confirmer la réaffectation'"
        />
      </div>
    </form>
  </DsfrModal>
</template>

<style scoped>
.transfer-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem 2rem;
  padding: 1rem;
  background: var(--background-alt-grey);
}
.transfer-summary dd {
  margin: 0;
  font-weight: bold;
}
</style>
