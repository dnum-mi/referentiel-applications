<script lang="ts" setup>
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import { RelationType, type ApplicationDto } from "@/client";
import { useApplicationSearch } from "@/composables/use-application-search";
import {
  IS_MEDIATION_SERVICE,
  NEUTRAL_RELATION_FILTERS,
  RELATION_TYPE_FILTERS,
  RELATION_TYPE_FILTERS_ARRAY,
  type FilterableRelationField,
  type MediationServiceField,
  type RelationTypeFilter,
} from "@/types/relation-type-filter";
import { typeguardIncludes } from "@/utils/typeguard-includes";
import { watch } from "vue";

const { searchApplications, setFilter, filters } = useApplicationSearch();
const isLoading = ref(false);
const defaultValue = ref<undefined | string>(undefined);
const referenceError = ref("");

async function performSearch(query: string) {
  const response = await searchApplications(
    { search: query, page: 0, pageSize: 10, ...NEUTRAL_RELATION_FILTERS, relationAppId: undefined },
    false,
  );
  return response.results;
}

const updateSelectedValue = (application?: Pick<ApplicationDto, "label" | "id">) => {
  setFilter({
    page: 0,
    relationAppId: application?.id,
  });
};

type RelationField = FilterableRelationField | MediationServiceField;

const relationFields: { field: RelationField; label: string; testId: string; tooltip: string }[] = [
  {
    field: RelationType.IS_PART_OF,
    label: "Fait partie de",
    testId: "relation-is_part_of-select",
    tooltip:
      "Applications qui font partie de l’application sélectionnée ci-dessus. Inclure pour ne garder que celles-ci, Exclure pour les retirer, Neutre pour ignorer ce critère.",
  },
  {
    field: RelationType.IN_REPLACEMENT_OF,
    label: "Remplace",
    testId: "relation-in_replacement_of-select",
    tooltip:
      "Applications qui remplacent l’application sélectionnée ci-dessus. Inclure pour ne garder que celles-ci, Exclure pour les retirer, Neutre pour ignorer ce critère.",
  },
  {
    field: RelationType.IS_SERVICE_USER_OF,
    label: "Utilise le service de",
    testId: "relation-is_service_user_of-select",
    tooltip:
      "Applications qui utilisent un service fourni par l’application sélectionnée ci-dessus. Inclure pour ne garder que celles-ci, Exclure pour les retirer, Neutre pour ignorer ce critère.",
  },
  {
    field: RelationType.IS_DATA_USER_OF,
    label: "Utilise la donnée de",
    testId: "relation-is_data_user_of-select",
    tooltip:
      "Applications qui utilisent des données fournies par l’application sélectionnée ci-dessus. Inclure pour ne garder que celles-ci, Exclure pour les retirer, Neutre pour ignorer ce critère.",
  },
  {
    field: RelationType.USE_SSO_OF,
    label: "Utilise le SSO de",
    testId: "relation-use_sso_of-select",
    tooltip:
      "Applications qui utilisent l’authentification unique (SSO) de l’application sélectionnée ci-dessus. Inclure pour ne garder que celles-ci, Exclure pour les retirer, Neutre pour ignorer ce critère.",
  },
  {
    field: RelationType.IS_CORRELATED_WITH,
    label: "Est corrélée à",
    testId: "relation-is_correlated_with-select",
    tooltip:
      "Applications corrélées à l’application sélectionnée ci-dessus (doublons potentiels, périmètres proches). La relation est symétrique : les deux directions sont considérées. Inclure pour ne garder que celles-ci, Exclure pour les retirer, Neutre pour ignorer ce critère.",
  },
  {
    field: IS_MEDIATION_SERVICE,
    label: "Service de médiation",
    testId: "relation-mediation-service-select",
    tooltip:
      "Applications qui assurent un service de médiation pour l’application sélectionnée ci-dessus. Inclure pour ne garder que celles-ci, Exclure pour les retirer, Neutre pour ignorer ce critère.",
  },
];

const optionsMap: { text: string; value: RelationTypeFilter }[] = [
  {
    text: "Neutre",
    value: "NEUTRAL",
  },
  {
    text: "Inclure",
    value: "INCLUDE",
  },
  {
    text: "Exclure",
    value: "EXCLUDE",
  },
];

const updateFilter = (filterKey: RelationField, value: string | number) => {
  if (typeof value === "string" && typeguardIncludes(value, RELATION_TYPE_FILTERS_ARRAY)) {
    setFilter({ [filterKey]: value || undefined, page: 0 });
  }
};

watch(
  () => filters.value.relationAppId,
  async (relationAppId, _previousId, onCleanup) => {
    let active = true;
    onCleanup(() => {
      active = false;
    });
    referenceError.value = "";
    defaultValue.value = relationAppId ? "Chargement de la référence…" : undefined;
    if (!relationAppId) return;
    try {
      const response = await api.applicationControllerFindOne({
        path: { applicationId: relationAppId },
      });
      if (!active) return;
      if (!isApiSuccess(response) || !response.data) throw new Error("Référence indisponible");
      defaultValue.value = response.data.label;
    } catch {
      if (!active) return;
      defaultValue.value = "Application de référence indisponible";
      referenceError.value = "Impossible de charger l’application de référence. Le filtre reste appliqué.";
    }
  },
  { immediate: true },
);
</script>

<template>
  <div class="relation-filters">
    <SuggestionsInput
      @update:selected-value="updateSelectedValue"
      :default-value="defaultValue"
      :search-data-function="performSearch"
      search-error-message="Erreur lors de la recherche d'applications."
      @update:is-loading="isLoading = $event"
      label="Rechercher une application"
      tooltip-content="Sélectionne l’application de référence utilisée pour filtrer les relations ci-dessous (fait partie de, remplace, utilise le service de…)."
      placeholder="Tapez au moins 3 caractères"
      data-testid="relation-suggestions-input"
    />
    <p role="alert" class="fr-error-text" data-testid="relation-reference-error">{{ referenceError }}</p>
    <FilterWithHelp v-for="{ field, testId, label, tooltip } in relationFields" :key="field">
      <DsfrSelect
        :model-value="filters[field] || RELATION_TYPE_FILTERS.neutral"
        :options="optionsMap"
        :disabled="isLoading"
        :aria-describedby="`relation-${field}-tooltip-desc`"
        :data-testid="testId"
        @update:model-value="updateFilter(field, $event)"
      >
        <template #label>{{ label }}</template>
      </DsfrSelect>
      <template #help>
        <DsfrTooltip :aria-label="`Afficher l’aide sur le filtre ${label}`" :id="`relation-${field}-tooltip-desc`" :content="tooltip" />
      </template>
    </FilterWithHelp>
  </div>
</template>

<style scoped>
.relation-filters {
  display: flex;
  flex-direction: column;
}
.fr-error-text:empty {
  position: absolute;
  margin: 0;
}
</style>
