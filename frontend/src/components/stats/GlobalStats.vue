<script setup lang="ts">
import { toDateInputValue } from "@/composables/use-date";
import { onBeforeUnmount, onMounted, ref, computed, watch } from "vue";
import { useHostingStore } from "@/stores/hostingStore";
import { useStatisticsStore } from "@/stores/statisticsStore";
import { useUserStore } from "@/stores/userStore";
import api from "@/api/index";
import { isApiSuccess } from "@/api/api-result";

const actorsNb = ref<number>();
const compliancesNb = ref<number>();
const hostingsNb = ref<number>();
const endOfLifeAppsNb = ref<number | null>(null);
const endOfLifeError = ref(false);
const isLoading = ref(true);
const referenceDate = new Date();

const statisticStore = useStatisticsStore();
const hostingStore = useHostingStore();
const userStore = useUserStore();
let endOfLifeRequestSequence = 0;

const indicators = computed(() => [
  { title: "Nombre d'applications", value: statisticStore.totalApplications },
  { title: "Nombre d'acteurs", value: actorsNb.value },
  { title: "Nombre de conformités", value: compliancesNb.value },
  { title: "Nombre d'hébergements", value: hostingsNb.value },
  ...(userStore.canListTechnologies
    ? [
        {
          title: "Applications concernées par une fin de vie dans votre périmètre",
          value: endOfLifeAppsNb.value,
          loading: endOfLifeAppsNb.value === null && !endOfLifeError.value,
        },
      ]
    : []),
]);

async function loadStats() {
  await Promise.allSettled([
    statisticStore.countApplications(true),
    api.actorControllerCountAllActors().then((response) => {
      if (isApiSuccess(response)) actorsNb.value = response.data;
    }),
    statisticStore.countCompliances().then((count) => {
      compliancesNb.value = count;
    }),
    hostingStore.countHostings().then((count) => {
      hostingsNb.value = count;
    }),
  ]);
  isLoading.value = false;
}

async function loadEndOfLifeStats() {
  const request = ++endOfLifeRequestSequence;
  endOfLifeAppsNb.value = null;
  endOfLifeError.value = false;
  if (!userStore.canListTechnologies) return;

  const isCurrentRequest = () => request === endOfLifeRequestSequence && userStore.canListTechnologies;
  try {
    // Le total couvre les fins de vie du périmètre autorisé. L'absence de statut
    // conserve ce filtre API historique ; `all` compterait aussi les technologies saines.
    const response = await api.endOfLifeControllerFindEndOfLifeApplications({ query: { page: 0, pageSize: 1 } });
    if (!isCurrentRequest()) return;
    if (!isApiSuccess(response) || response.data?.total == null) {
      endOfLifeError.value = true;
      return;
    }
    endOfLifeAppsNb.value = response.data.total;
  } catch {
    if (isCurrentRequest()) endOfLifeError.value = true;
  }
}

watch(
  () => [
    userStore.canListTechnologies,
    userStore.user?.id,
    userStore.user?.role,
    userStore.user?.scopeOrganizationId,
    userStore.user?.scopeOrganization?.path,
  ],
  loadEndOfLifeStats,
  { immediate: true, flush: "sync" },
);

onBeforeUnmount(() => endOfLifeRequestSequence++);

onMounted(loadStats);
</script>

<template>
  <section aria-labelledby="global-stats-title">
    <h2 id="global-stats-title">
      Informations au <time :datetime="toDateInputValue(referenceDate)">{{ referenceDate.toLocaleDateString("fr-FR") }}</time>
    </h2>
    <output v-if="isLoading" data-testid="global-stats-loading">Chargement…</output>
    <div v-else class="indicators" data-testid="global-stats-data">
      <DsfrCard
        v-for="({ title, value, loading }, index) in indicators"
        :key="title"
        :title="title"
        :class="{ 'numeric-indicator': value != null }"
        :description="loading ? 'Chargement…' : (value?.toLocaleString('fr-FR') ?? 'Indisponible')"
        no-arrow
        size="sm"
        :data-testid="`global-stats-item-${index}`"
      />
    </div>
  </section>
</template>

<style scoped>
.indicators {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
  gap: 1rem;
}
.indicators :deep(.fr-card__content) {
  padding: 0;
}
.indicators :deep(.fr-card__title) {
  padding: 1.5rem 1.5rem 1rem;
  font-size: 1.125rem;
  line-height: 1.5rem;
}
.indicators :deep(.fr-card__desc) {
  margin-top: auto;
  padding: 0.75rem 1.5rem;
  border-top: 1px solid var(--border-default-grey);
  background-color: var(--background-alt-blue-france);
  line-height: 2.5rem;
}
.numeric-indicator :deep(.fr-card__desc) {
  color: var(--text-title-blue-france);
  font-size: 2rem;
  font-weight: 700;
}
</style>
