<script setup lang="ts">
import SearchHeader from "@/components/search/SearchHeader.vue";
import AppLoader from "@/components/AppLoader.vue";
import ApplicationSearchActions from "@/components/ApplicationSearchActions.vue";
import ApplicationTableView from "@/components/ApplicationTableView.vue";
import SidebarFilters from "@/components/search/SidebarFilter.vue";
import { useApplicationSearch } from "@/composables/use-application-search";
import { useSearchAccessContext } from "@/composables/use-search-access-context";
import { useStatisticsStore } from "@/stores/statisticsStore";
import { useUserStore } from "@/stores/userStore";
import { computed, onMounted, ref, watch } from "vue";

const faqOpen = ref(false);
const statsStore = useStatisticsStore();
const { isLoading, searchApplications, averageIq, total, page, pageSize, error } = useApplicationSearch({ syncFromRoute: true });
const userStore = useUserStore();
const accessContext = useSearchAccessContext();

onMounted(() => {
  statsStore.countApplications();
  searchApplications().catch(() => {});
});

// Le composable purge immédiatement les données de l'ancien contexte. Seule la
// page du catalogue relance ensuite sa recherche, avec les filtres conservés.
watch(
  accessContext,
  () => {
    if (userStore.hasApplicationAccess) searchApplications().catch(() => {});
  },
  { flush: "post" },
);

const resultsStatus = computed(() => {
  if (isLoading.value) return "Chargement des résultats…";
  if (error.value) return "La recherche a échoué. Les résultats n’ont pas été actualisés.";
  const pageCount = pageSize.value > 0 ? Math.max(1, Math.ceil(total.value / pageSize.value)) : 1;
  const currentPage = Math.max(0, Math.min(page.value, pageCount - 1)) + 1;
  return `${total.value} application${total.value === 1 ? "" : "s"} trouvée${total.value === 1 ? "" : "s"}. Page ${currentPage} sur ${pageCount}.`;
});

const averageIqDisplay = computed(() => {
  if (averageIq.value === null) return "-";
  const rounded = Math.round(averageIq.value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
});
</script>

<template>
  <div class="layout" data-testid="application-view">
    <SidebarFilters data-testid="application-filters" />

    <section class="main-content" data-testid="main-content">
      <h1 class="fr-h1" data-testid="application-search-title">Applications</h1>

      <div class="search-actions-wrapper" data-testid="application-search-actions-wrapper">
        <ApplicationSearchActions />
      </div>

      <div v-if="isLoading" class="loader" data-testid="application-loader" aria-hidden="true">
        <AppLoader />
      </div>

      <output class="fr-sr-only" aria-live="polite" aria-atomic="true" data-testid="application-results-status">
        {{ resultsStatus }}
      </output>

      <p class="average-iq" data-testid="application-average-iq">
        <span class="average-iq__label">IQ moyen (Applications Filtrées) : </span>
        <span class="average-iq__value">{{ averageIqDisplay }}</span>
      </p>

      <section
        id="application-results"
        class="application-results"
        aria-labelledby="application-results-title"
        :aria-busy="isLoading"
        tabindex="-1"
      >
        <div class="results-heading">
          <h2 id="application-results-title" class="fr-h4 fr-mb-0">Liste des applications</h2>
          <button
            type="button"
            class="fr-btn fr-btn--tertiary-no-outline fr-btn--sm fr-icon-question-line fr-btn--icon-left"
            aria-haspopup="dialog"
            @click="faqOpen = true"
          >
            Questions fréquentes
          </button>
        </div>
        <p class="table-scroll-hint fr-hint-text">Le tableau défile horizontalement pour consulter toutes les colonnes.</p>
        <SearchHeader />
        <ApplicationTableView data-testid="application-table-view" />
      </section>
    </section>
  </div>

  <DsfrModal :opened="faqOpen" title="Questions fréquentes" @close="faqOpen = false">
    <h3 class="fr-h6">Comment retrouver une application&nbsp;?</h3>
    <p>Saisissez les premières lettres de son nom puis sélectionnez une suggestion pour ouvrir sa fiche.</p>
    <h3 class="fr-h6">Comment afficher tous les résultats&nbsp;?</h3>
    <p>Saisissez un ou plusieurs mots entiers et validez avec Entrée ou la loupe. Utilisez ensuite les filtres pour affiner la liste.</p>
    <h3 class="fr-h6">Pourquoi ma recherche ne donne-t-elle rien&nbsp;?</h3>
    <p>Vérifiez l’orthographe et les filtres actifs. La liste dépend aussi de vos droits d’accès.</p>
  </DsfrModal>
</template>

<style scoped>
.layout {
  display: flex;
  min-height: 100%;
}

.skip-link {
  position: absolute;
  left: -9999px;
  top: auto;
  width: 1px;
  height: 1px;
  overflow: hidden;
  z-index: -9999;
}
.skip-link:focus {
  left: 1rem;
  top: 1rem;
  z-index: 1000;
  width: auto;
  height: auto;
  padding: 0.5rem 0.75rem;
  background: #005ea5;
  color: #fff;
  border-radius: 4px;
  text-decoration: none;
}

@media (max-width: 768px) {
  .layout {
    flex-direction: column;
  }
}

.main-content {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  align-items: center;
  column-gap: 1rem;
  min-width: 0;
  padding: 1rem 2rem;
  overflow-x: auto;
}

.loader {
  display: flex;
  justify-content: center;
  margin-top: 3rem;
}

.main-content > h1 {
  flex: 1 1 min-content;
  margin-bottom: 1.25rem;
}

.search-actions-wrapper {
  max-width: 100%;
  margin-bottom: 1.25rem;
}

.loader,
.average-iq,
.application-results {
  flex-basis: 100%;
  min-width: 0;
}

.average-iq {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  margin: 0.25rem 0 1.25rem;
}

.average-iq__label {
  color: var(--text-mention-grey);
}

.average-iq__value {
  font-weight: 600;
}

.chart-section {
  margin: 1.5rem 0;
  padding: 1rem;
  background: var(--background-default-grey);
  border-radius: 0.5rem;
}

.results-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-bottom: 1rem;
}

.application-results .search-header {
  justify-content: flex-start;
  margin: 0 0 1rem;
}

.application-results {
  margin-top: 0.5rem;
}

.table-scroll-hint {
  display: none;
}

@media (max-width: 768px) {
  .main-content {
    padding-inline: 1rem;
  }

  .search-actions-wrapper {
    width: 100%;
  }

  .table-scroll-hint {
    display: block;
  }
}

.sr-only {
  position: absolute !important;
  height: 1px;
  width: 1px;
  overflow: hidden;
  clip: rect(1px, 1px, 1px, 1px);
  white-space: nowrap;
  border: 0;
  padding: 0;
  margin: -1px;
}
</style>
