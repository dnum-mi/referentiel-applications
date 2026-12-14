<script setup lang="ts">
import { computed, ref, watch } from "vue";
import api from "@/api/index";
import { isApiSuccess } from "@/api/api-result";
import { useSearchAccessContext } from "@/composables/use-search-access-context";
import { useUserStore } from "@/stores/userStore";

const userStore = useUserStore();
const date = ref(new Date());
const formatter = new Intl.NumberFormat("fr-FR");
const indicators = computed(() => [
  {
    label: "Nombre d’applications",
    // Comme dans le catalogue, inclure aussi les fiches sans IQ.
    load: () => api.applicationControllerSearch({ query: { pageSize: 1, iq__isNull: true } }),
  },
  { label: "Nombre d’acteurs", load: () => api.actorControllerCountAllActors() },
  { label: "Nombre de conformités", load: () => api.complianceControllerCountAllCompliances() },
  { label: "Nombre d’hébergements", load: () => api.hostingsControllerCountAllHostings() },
  ...(userStore.canListTechnologies
    ? [
        {
          label: "Applications concernées par une fin de vie dans votre périmètre",
          load: () => api.endOfLifeControllerFindEndOfLifeApplications({ query: { page: 0, pageSize: 1 } }),
        },
      ]
    : []),
]);

// Une valeur absente pendant le chargement, puis un total ou null en cas d'erreur.
// Chaque profil a son propre tableau pour isoler les réponses qui arrivent en retard.
const counts = ref<(number | null | undefined)[]>([]);
watch(
  [useSearchAccessContext(), () => userStore.canListTechnologies],
  () => {
    date.value = new Date();
    counts.value = [];
    const current = counts.value;
    indicators.value.forEach(async ({ load }, index) => {
      try {
        const response = await load();
        // Les compteurs scalaires peuvent arriver sous forme de texte HTTP.
        const raw: unknown = typeof response.data === "object" ? response.data?.total : response.data;
        const value = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
        current[index] = isApiSuccess(response) && typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
      } catch {
        current[index] = null;
      }
    });
  },
  { immediate: true, flush: "sync" },
);
</script>

<template>
  <section aria-labelledby="global-stats-title">
    <h2 id="global-stats-title" class="fr-h4">
      Informations au <time :datetime="date.toISOString()">{{ date.toLocaleDateString("fr-FR") }}</time>
    </h2>
    <dl class="indicators" data-testid="global-stats-data">
      <div v-for="({ label }, index) in indicators" :key="label" class="fr-card fr-card--sm" :data-testid="`global-stats-item-${index}`">
        <dt class="fr-text--bold fr-mb-1w">{{ label }}</dt>
        <dd class="fr-m-0" aria-live="polite">
          <span v-if="counts[index] === undefined" data-testid="global-stats-loading">Chargement…</span>
          <span v-else-if="counts[index] === null">Indisponible</span>
          <span v-else class="fr-h3 fr-text-title--blue-france">{{ formatter.format(counts[index]) }}</span>
        </dd>
      </div>
    </dl>
  </section>
</template>

<style scoped>
.indicators {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
  gap: 1rem;
  margin: 0;
}
.indicators .fr-card {
  padding: 1rem;
  overflow-wrap: anywhere;
  justify-content: space-between;
}
</style>
