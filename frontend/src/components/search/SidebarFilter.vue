<script setup lang="ts">
import { ref, computed, nextTick, useId, watch, provide } from "vue";
import { useMediaQuery } from "@vueuse/core";
import { useRoute } from "vue-router";
import { Roles } from "@/client/types.gen";
import { useApplicationSearch } from "@/composables/use-application-search";
import { useMditCampaigns } from "@/composables/use-mdit-campaigns";
import CampaignFilter from "@/components/search/CampaignFilter.vue";
import ActorFilter from "@/components/search/ActorFilter.vue";
import HostingFilter from "@/components/search/HostingFilter.vue";
import QualityFilter from "@/components/search/QualityFilter.vue";
import ApplicationFilter from "@/components/search/ApplicationFilter.vue";
import PriorityRestartFilter from "@/components/search/PriorityRestartFilter.vue";
import DataFilter from "@/components/search/DataFilter.vue";
import TechnologyFilter from "@/components/search/TechnologyFilter.vue";
import { useStatisticsStore } from "@/stores/statisticsStore";
import { useUserStore } from "@/stores/userStore";
import SavedFiltersPanel from "./SavedFiltersPanel.vue";
import StatusFilter from "./StatusFilter.vue";
import { DsfrButton, registerAccordionKey } from "@gouvminint/vue-dsfr";

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    isLockMyPermission?: boolean;
    type?: "technicalDebtPoints" | "applications";
  }>(),
  {
    isLockMyPermission: false,
    type: "applications",
  },
);

const isMobile = useMediaQuery("(max-width: 768px)");
const sidebarOpen = ref(!isMobile.value);
const sidebarRef = ref<HTMLElement | null>(null);
const toggleRef = ref<HTMLButtonElement | null>(null);
const sidebarId = `application-filters-${useId()}`;

function toggleSidebar() {
  sidebarOpen.value = !sidebarOpen.value;
  // WebKit ne focalise pas toujours un bouton au clic : ne pas cacher le contrôle actif.
  toggleRef.value?.focus();
}

watch(isMobile, async (mobile) => {
  const restoreFocus = mobile && sidebarRef.value?.contains(document.activeElement);
  sidebarOpen.value = !mobile;
  if (restoreFocus) {
    await nextTick();
    toggleRef.value?.focus();
  }
});
const route = useRoute();
// Le sélecteur de campagne (millésime) ne concerne que le diagramme Time.
const isTimeRoute = computed(() => route.path === "/time");
const { total: applicationsTotal, hasActiveFilters, resetFilters, filters, setFilter, TIME_DEFAULT_FILTERS } = useApplicationSearch();
const { latestYear } = useMditCampaigns();

const titleRef = ref<HTMLElement | null>(null);
const showReset = computed(() => hasActiveFilters(isTimeRoute.value ? latestYear.value : undefined, props.isLockMyPermission));

async function handleReset() {
  resetFilters(
    isTimeRoute.value ? { ...TIME_DEFAULT_FILTERS, millesime: latestYear.value, myApplications: props.isLockMyPermission } : undefined,
  );
  await nextTick();
  titleRef.value?.focus();
}
const statsStore = useStatisticsStore();
const userStore = useUserStore();

// L’injection DSFR fournit un booléen dès le premier rendu. Sans groupe ni ce
// registre, DsfrAccordion commence avec un état undefined et omet aria-expanded.
// Chaque filtre garde son propre état pour permettre plusieurs panneaux ouverts.
provide(registerAccordionKey, () => {
  const isActive = ref(false);
  return {
    isActive,
    expand: () => {
      isActive.value = !isActive.value;
    },
  };
});

const isMyAppsFilterActive = computed({
  get: () => !!filters.value.myApplications,
  set: (value: boolean) => setFilter({ myApplications: value ? true : undefined, page: 0 }),
});

const myAppsHint = computed(() => {
  const user = userStore.user;
  if (user?.role !== Roles.ADMIN) return "Inclut les applications où vous êtes acteur à titre individuel ou via un groupe.";
  return user.scopeOrganizationId
    ? "Les applications dont vous êtes acteur ou que vous administrez dans votre périmètre."
    : "Inclut toutes les applications auxquelles vous avez accès.";
});

const isSubscribedAppsFilterActive = computed({
  get: () => !!(userStore.user?.email && filters.value.subscribersEmail),
  set: (value: boolean) => setFilter({ subscribersEmail: value ? true : undefined, page: 0 }),
});

const total = computed(() => {
  return props.type === "applications" ? applicationsTotal : statsStore.technicalDebtPointTotal;
});
</script>

<template>
  <button
    ref="toggleRef"
    type="button"
    class="sidebar-toggle"
    data-testid="sidebar-toggle"
    :aria-label="sidebarOpen ? 'Fermer les filtres' : 'Ouvrir les filtres'"
    :aria-expanded="sidebarOpen"
    :aria-controls="sidebarId"
    @click="toggleSidebar"
  >
    <VIcon :name="sidebarOpen ? 'ri-arrow-left-s-line' : 'ri-arrow-right-s-line'" class="sidebar-toggle-icon" aria-hidden="true" />
    <span v-if="isMobile">{{ sidebarOpen ? "Fermer les filtres" : "Ouvrir les filtres" }}</span>
  </button>

  <Transition name="sidebar-width">
    <aside
      v-show="sidebarOpen"
      :id="sidebarId"
      ref="sidebarRef"
      class="sidebar"
      v-bind="$attrs"
      :aria-labelledby="`${sidebarId}-title`"
      data-testid="sidebar-filter"
    >
      <div class="filters-wrapper">
        <div class="sidebar-header">
          <h2 ref="titleRef" tabindex="-1" :id="`${sidebarId}-title`" class="fr-h6 fr-mb-0">Filtres</h2>
          <DsfrButton v-if="showReset" tertiary size="small" data-testid="sidebar-reset-filters-button" @click="handleReset">
            Réinitialiser
          </DsfrButton>
        </div>

        <DsfrAccordion v-if="userStore.user?.email" title="Filtres sauvegardés" data-testid="sidebar-accordion-saved-filters">
          <SavedFiltersPanel />
        </DsfrAccordion>

        <p class="total-count" data-testid="sidebar-total-count">
          {{ total }} application(s) trouvée(s)<template v-if="statsStore.totalApplications !== null">
            sur {{ statsStore.totalApplications }}</template
          >
        </p>

        <!-- DsfrToggleSwitch impose le libellé comme description et ne permet pas de relier l’aide au champ. -->
        <FilterWithHelp v-if="userStore.user?.email">
          <div class="fr-toggle" data-testid="my-apps-filter-toggle">
            <input
              :id="`${sidebarId}-my-apps`"
              v-model="isMyAppsFilterActive"
              type="checkbox"
              class="fr-toggle__input"
              :disabled="props.isLockMyPermission"
              :aria-describedby="`${sidebarId}-my-apps-hint`"
            />
            <label class="fr-toggle__label" :for="`${sidebarId}-my-apps`">Mes Applications</label>
          </div>
          <template #help>
            <DsfrTooltip
              :id="`${sidebarId}-my-apps-hint`"
              class="fr-mt-n1v"
              aria-label="Afficher l’aide sur le filtre Mes Applications"
              :content="myAppsHint"
            />
          </template>
        </FilterWithHelp>

        <FilterWithHelp>
          <div class="fr-toggle" data-testid="my-apps-filter-toggle-subscribed">
            <input
              :id="`${sidebarId}-subscriptions`"
              v-model="isSubscribedAppsFilterActive"
              type="checkbox"
              class="fr-toggle__input"
              :aria-describedby="`${sidebarId}-subscriptions-hint`"
            />
            <label class="fr-toggle__label" :for="`${sidebarId}-subscriptions`">Mes Abonnements</label>
          </div>
          <template #help>
            <DsfrTooltip
              :id="`${sidebarId}-subscriptions-hint`"
              class="fr-mt-n1v"
              aria-label="Afficher l’aide sur le filtre Mes Abonnements"
              content="Affiche uniquement les applications auxquelles vous êtes abonné."
            />
          </template>
        </FilterWithHelp>

        <DsfrAccordion title="Portefeuilles" class="fr-pt-3v" data-testid="sidebar-accordion-portfolio">
          <BusinessDivisionSearch
            label="Direction métier"
            tooltip-content="Recherche les applications rattachées à au moins une des directions de métier sélectionnées."
            :business-division-ids="filters.businessDivisionId"
            @update:business-division-ids="(ids) => setFilter({ businessDivisionId: ids, page: 0 })"
          />
          <CampaignFilter v-if="isTimeRoute" />
        </DsfrAccordion>

        <DsfrAccordion title="Informations générales" data-testid="sidebar-accordion-general">
          <ApplicationFilter />
          <PriorityRestartFilter />
        </DsfrAccordion>

        <DsfrAccordion title="Statuts" data-testid="sidebar-accordion-status">
          <StatusFilter />
        </DsfrAccordion>

        <DsfrAccordion title="Organisations & Acteurs" data-testid="sidebar-accordion-organization">
          <ActorFilter />
        </DsfrAccordion>

        <DsfrAccordion title="Hébergements" data-testid="sidebar-accordion-hosting">
          <HostingFilter />
        </DsfrAccordion>

        <DsfrAccordion title="Conformités" data-testid="sidebar-accordion-compliance">
          <ComplianceFilter />
        </DsfrAccordion>

        <DsfrAccordion title="Relations" data-testid="sidebar-accordion-relations">
          <RelationFilter />
        </DsfrAccordion>

        <DsfrAccordion title="Données" data-testid="sidebar-accordion-donnees">
          <DataFilter />
        </DsfrAccordion>

        <DsfrAccordion title="Indices de qualité" data-testid="sidebar-accordion-quality">
          <QualityFilter />
        </DsfrAccordion>

        <DsfrAccordion v-if="userStore.canListTechnologies" title="Technologies" data-testid="sidebar-accordion-technologies">
          <TechnologyFilter />
        </DsfrAccordion>
      </div>
    </aside>
  </Transition>
</template>

<style scoped>
.fr-toggle__label::before {
  margin-right: 1rem;
}

.sidebar,
.sidebar-toggle {
  --sidebar-width: 280px;
}

.sidebar {
  width: var(--sidebar-width);
  flex-shrink: 0;
  border-right: 1px solid var(--border-contrast-grey);
  box-shadow: 2px 0 8px rgba(0, 0, 0, 0.03);
  max-height: 100%;
  position: relative;
  z-index: 5;
  display: flex;
  flex-direction: column;
  padding: 1rem 0.5rem;
  transition: all 0.3s ease;
}

/* Chaque panneau conserve son trait inférieur. Le panneau précédent
   fournit déjà la séparation haute de son voisin. */
.filters-wrapper :deep(.fr-accordion + .fr-accordion::before) {
  box-shadow: 0 1px 0 0 var(--border-default-grey);
}

.sidebar-toggle {
  position: fixed;
  top: 50%;
  left: 0;
  transform: translateY(-50%);
  background: var(--background-default-grey);
  border: 1px solid var(--border-contrast-grey);
  border-radius: 0 6px 6px 0;
  width: 32px;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-default-grey);
  box-shadow: 2px 2px 6px rgba(0, 0, 0, 0.08);
  cursor: pointer;
  transition: all 0.2s ease;
  z-index: 1010;
}

.sidebar-toggle:hover {
  background-color: var(--background-default-grey-hover);
}

.sidebar-toggle[aria-expanded="true"] {
  left: var(--sidebar-width);
  z-index: 4;
}

.sidebar-toggle-icon {
  font-size: 1.2rem;
}

.filters-wrapper {
  flex: 1;
  overflow-y: auto;
  padding: 0 0.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.filters-wrapper :deep(.fr-collapse > .filter-section),
.filters-wrapper :deep(.fr-collapse > .filter-with-help) {
  margin-bottom: 0;
}

.filters-wrapper :deep(.fr-collapse > * + :is(.filter-with-help, .filter-checkbox-set, .campaign-filter)) {
  margin-top: 1rem;
}

.filters-wrapper :deep(:is(.filter-section, .hosting-filters, .relation-filters)) {
  gap: 1rem;
}

.filters-wrapper :deep(.fr-label) {
  overflow-wrap: anywhere;
}

.sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 2rem;
  margin-bottom: 1rem;
}

.total-count {
  font-size: 0.875rem;
  margin: 0.25rem 0 0;
}

@media (max-width: 768px) {
  .sidebar {
    width: 100%;
    max-height: none;
    box-sizing: border-box;
    border-right: none;
    border-bottom: 1px solid var(--border-contrast-grey);
    padding: 1rem;
  }

  .filters-wrapper {
    overflow: visible;
  }

  .sidebar-toggle {
    position: static;
    transform: none;
    width: fit-content;
    height: auto;
    min-height: 3rem;
    margin: 1rem;
    padding: 0.5rem 1rem;
    gap: 0.5rem;
    border-radius: 0;
    align-self: flex-start;
  }
}
</style>
