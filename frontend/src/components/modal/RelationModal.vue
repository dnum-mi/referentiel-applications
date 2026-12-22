<script setup lang="ts">
import { computed, ref, watch } from "vue";
import SuggestionsInput from "../SuggestionsInput.vue";
import { RelationType, type ApplicationDto, type RelationDto } from "@/client/types.gen";
import { useApplicationSearch } from "@/composables/use-application-search";
import { NEUTRAL_RELATION_FILTERS } from "@/types/relation-type-filter";
import type { RelationCreate, RelationUpdate } from "@/models/relations";
import { buildRelationUpdate } from "@/utils/relation-update";

const props = withDefaults(
  defineProps<{
    mode: "add" | "edit";
    opened?: boolean;
    title: string;
    applicationId: string;
    applicationLabel: string;
    saving?: boolean;
    successorForbidden?: boolean;
    relation?: RelationDto | null;
  }>(),
  { opened: false, relation: null },
);

const emit = defineEmits<{
  close: [];
  addRelation: [payload: RelationCreate];
  updateRelation: [payload: RelationUpdate];
}>();

const { searchApplications } = useApplicationSearch();
const selectedApplication = ref<Pick<ApplicationDto, "id" | "label"> | null>(null);
const selectedMediationService = ref<Pick<ApplicationDto, "id" | "label"> | null>(null);
const relationType = ref<RelationType | "successor">(RelationType.IS_PART_OF);
const errorMessage = ref("");
const formKey = ref(0);
const testIdPrefix = computed(() => (props.mode === "edit" ? "edit-relation" : "relation"));
const canSelectApplication = computed(() => props.mode === "add" || props.relation?.applicationSourceId === props.applicationId);

function getCounterpart(relation: RelationDto | null) {
  if (!relation) return null;
  return relation.applicationSourceId === props.applicationId ? relation.targetApplication : relation.sourceApplication;
}

watch(
  [() => props.opened, () => props.mode, () => props.relation, () => props.applicationId],
  () => {
    const relation = props.mode === "edit" ? props.relation : null;
    selectedApplication.value = getCounterpart(relation);
    selectedMediationService.value = relation?.mediationService ?? null;
    relationType.value =
      relation?.type === RelationType.IN_REPLACEMENT_OF && relation.applicationTargetId === props.applicationId
        ? "successor"
        : (relation?.type ?? RelationType.IS_PART_OF);
    errorMessage.value = "";
    formKey.value++;
  },
  { immediate: true },
);

const relationTypesForSelect = [
  { value: RelationType.IS_PART_OF, text: "Fait partie de" },
  { value: RelationType.IN_REPLACEMENT_OF, text: "Remplace" },
  { value: "successor", text: "Est remplacée par" },
  { value: RelationType.IS_SERVICE_USER_OF, text: "Utilise le service de" },
  { value: RelationType.IS_DATA_USER_OF, text: "Utilise la donnée de" },
  { value: RelationType.USE_SSO_OF, text: "Utilise le SSO de" },
  { value: RelationType.IS_CORRELATED_WITH, text: "Est corrélée à" },
];
const previewLabel = computed(() => relationTypesForSelect.find(({ value }) => value === relationType.value)?.text.toLowerCase());
const displayedError = computed(
  () =>
    errorMessage.value ||
    (props.successorForbidden && relationType.value === "successor"
      ? `Demandez à une personne habilitée à modifier les relations de ${props.applicationLabel} de déclarer cette succession.`
      : ""),
);

async function searchApplicationsForRelation(query: string) {
  const response = await searchApplications({ search: query, pageSize: 10, ...NEUTRAL_RELATION_FILTERS, relationAppId: undefined }, false);
  return response.results;
}

function submitRelation() {
  errorMessage.value = "";
  const editedRelation = props.mode === "edit" ? props.relation : null;
  if (props.mode === "edit" && !editedRelation) {
    errorMessage.value = "La relation à mettre à jour est introuvable.";
    return;
  }
  if (!selectedApplication.value) {
    errorMessage.value = "L'application cible est requise.";
    return;
  }
  if (!relationType.value) {
    errorMessage.value = "Le type de relation est requis.";
    return;
  }
  if (!props.applicationId) {
    errorMessage.value = "L'application source est introuvable.";
    return;
  }

  const mediationServiceId = selectedMediationService.value?.id ?? null;
  const counterpartId = selectedApplication.value.id;
  if (
    (relationType.value === "successor" || relationType.value === RelationType.IN_REPLACEMENT_OF) &&
    counterpartId === props.applicationId
  ) {
    errorMessage.value = "Une application ne peut pas être son propre successeur.";
    return;
  }
  if (editedRelation) {
    emit(
      "updateRelation",
      buildRelationUpdate(editedRelation, props.applicationId, { type: relationType.value, mediationServiceId, counterpartId }),
    );
  } else if (relationType.value === "successor") {
    emit("addRelation", { successorId: counterpartId, mediationServiceId });
  } else {
    emit("addRelation", { applicationTargetId: counterpartId, type: relationType.value, mediationServiceId });
  }
}
</script>

<template>
  <DsfrModal :opened="opened" :title="title" :data-testid="`${testIdPrefix}-modal`" @close="emit('close')">
    <template #default>
      <div role="alert" aria-live="assertive" aria-atomic="true">
        <DsfrAlert
          v-if="displayedError"
          class="mb-4"
          tabindex="-1"
          type="error"
          title="Une erreur est survenue"
          :description="displayedError"
        />
      </div>
      <div class="relation-type">
        <DsfrSelect
          v-model="relationType"
          :options="relationTypesForSelect"
          label="Type de relation"
          default-unselected-text="Sélectionner une option"
          :data-testid="`${testIdPrefix}-type-select`"
        />
      </div>

      <template v-if="opened">
        <!-- Depuis la fiche cible, garder la source en lecture seule pour ne pas détacher la fiche courante (#2385). -->
        <SuggestionsInput
          v-if="canSelectApplication"
          class="fr-mb-2w"
          :key="`target-${formKey}`"
          :search-data-function="searchApplicationsForRelation"
          label="Rechercher une application"
          placeholder="Tapez au moins 3 caractères"
          search-error-message="Erreur lors de la recherche d'applications."
          data-testid="relation-suggestions-input"
          @update:selected-value="selectedApplication = $event ?? null"
        >
          <template #application-label="{ clearSelection }">
            <DsfrTag
              v-if="mode === 'add' && selectedApplication?.label"
              :label="selectedApplication.label"
              :value="selectedApplication.label"
              :selected="false"
              :small="false"
              selectable
              class="fr-tag--dismiss"
              style="margin-top: 15px"
              @select="clearSelection(selectedApplication?.label)"
            />
            <DsfrTag v-else-if="selectedApplication?.label" :label="selectedApplication.label" :small="false" style="margin-top: 15px" />
          </template>
        </SuggestionsInput>
        <div v-else class="linked-application" data-testid="relation-linked-application">
          <p class="fr-label">Application source liée</p>
          <DsfrTag v-if="selectedApplication?.label" :label="selectedApplication.label" :small="false" />
          <p class="fr-hint-text fr-mt-1w">
            Cette relation part de l'application ci-dessus. Depuis la fiche cible, seuls le type et le service de médiation sont
            modifiables.
          </p>
        </div>

        <p v-if="mode === 'add'" aria-live="polite">
          <template v-if="selectedApplication">{{ applicationLabel }} {{ previewLabel }} {{ selectedApplication.label }}</template>
        </p>

        <SuggestionsInput
          :key="`mediation-${formKey}`"
          :search-data-function="searchApplicationsForRelation"
          label="Rechercher un service de médiation (optionnel)"
          placeholder="Tapez au moins 3 caractères"
          search-error-message="Erreur lors de la recherche d'applications."
          data-testid="relation-suggestions-mediation-service-input"
          @update:selected-value="selectedMediationService = $event ?? null"
        >
          <template #application-label="{ clearSelection }">
            <DsfrTag
              v-if="selectedMediationService?.label"
              :label="selectedMediationService.label"
              :value="selectedMediationService.label"
              :selected="false"
              selectable
              style="margin-top: 15px"
              @select="clearSelection(selectedMediationService?.label)"
              class="fr-tag--dismiss"
            />
          </template>
        </SuggestionsInput>
      </template>
    </template>

    <template #footer>
      <DsfrButton label="Enregistrer" :disabled="saving" :data-testid="`${testIdPrefix}-save-btn`" @click="submitRelation" />
      <DsfrButton label="Annuler" secondary :data-testid="`${testIdPrefix}-cancel-btn`" @click="emit('close')" />
    </template>
  </DsfrModal>
</template>

<style scoped>
.relation-type {
  margin-top: 1rem;
}
</style>
