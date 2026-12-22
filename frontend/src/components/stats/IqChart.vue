<script setup lang="ts">
import { ref, watch, computed } from "vue";
import { storeToRefs } from "pinia";
import { useApplicationScope } from "@/composables/use-search-access-context";
import { useStatisticsStore } from "@/stores/statisticsStore";
import StatisticsChart from "./StatisticsChart.vue";
import { toDateInputValue } from "@/composables/use-date";

const applicationScope = useApplicationScope();
const statsStore = useStatisticsStore();
const { iqStats, isLoading, error } = storeToRefs(statsStore);

const today = new Date();
const fromDefault = new Date(today.getFullYear(), today.getMonth() - 5, 1);
const toDefault = today;

const defaultStartDate = toDateInputValue(fromDefault);
const defaultEndDate = toDateInputValue(toDefault);
const startDate = ref(defaultStartDate);
const endDate = ref(defaultEndDate);
const effectiveStartDate = computed(() => startDate.value || defaultStartDate);
const effectiveEndDate = computed(() => endDate.value || defaultEndDate);
const groupBy = ref<"day" | "week" | "month">("month");
const dateLabel = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split("-").reverse().join("/") : value);
const periodLabel = computed(() => `du ${dateLabel(effectiveStartDate.value)} au ${dateLabel(effectiveEndDate.value)}`);

const groupNames = { day: "Jour", week: "Semaine", month: "Mois" };
const groupOptions = Object.entries(groupNames).map(([value, text]) => ({ value, text }));
const tableColumns = computed(() => [
  { field: "date", header: groupBy.value === "week" ? "Semaine du" : groupNames[groupBy.value], sortable: true, sortField: "period" },
  { field: "iq_moyen", header: "IQ moyen (%)", sortable: true },
]);
const dateFormatter = computed(
  () =>
    new Intl.DateTimeFormat("fr-FR", {
      day: groupBy.value === "month" ? undefined : "2-digit",
      month: groupBy.value === "month" ? "short" : "2-digit",
      year: "numeric",
      timeZone: "UTC",
    }),
);
const tableData = computed(() =>
  iqStats.value.map(({ label, moyenne }) => ({
    period: label,
    date: dateFormatter.value.format(new Date(label)),
    iq_moyen: moyenne,
  })),
);

watch(
  [startDate, endDate, groupBy],
  async () => {
    try {
      if (applicationScope.value) await statsStore.fetchIqStats(undefined, undefined, "day");
      else await statsStore.fetchIqStats(effectiveStartDate.value, effectiveEndDate.value, groupBy.value);
    } catch {
      // Le store expose l’erreur de la requête courante.
    }
  },
  { immediate: true },
);
</script>

<template>
  <section v-if="applicationScope" aria-labelledby="iq-today-title">
    <h2 id="iq-today-title">IQ moyen du jour</h2>
    <p>L’historique de l’IQ n’est pas disponible pour ce périmètre.</p>
    <output v-if="isLoading">Chargement…</output>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <output v-else-if="iqStats.length">{{ iqStats[0].moyenne.toLocaleString("fr-FR") }} %</output>
    <p v-else>Aucune application du périmètre ne dispose d’un IQ.</p>
  </section>
  <StatisticsChart
    v-else
    id="iq-chart"
    type="line"
    :title="`Évolution de l’IQ moyen ${periodLabel}`"
    :description="`Évolution de l’IQ moyen ${periodLabel}. L’axe horizontal indique les dates par ${groupNames[groupBy].toLowerCase()}, l’axe vertical l’IQ moyen en pourcentage.`"
    :caption="`IQ moyen ${periodLabel}`"
    :columns="tableColumns"
    :rows="tableData"
    :loading="isLoading"
    :error="error"
  >
    <div class="fr-grid-row fr-grid-row--bottom fr-grid-row--gutters fr-mb-3w">
      <div class="fr-col-12 fr-col-md-4">
        <DsfrInput
          v-model="startDate"
          class="fr-mb-md-0"
          type="date"
          label="Du"
          :hint="`Par défaut : ${dateLabel(defaultStartDate)}`"
          label-visible
          data-testid="iq-chart-start-date"
        />
      </div>
      <div class="fr-col-12 fr-col-md-4">
        <DsfrInput
          v-model="endDate"
          class="fr-mb-md-0"
          type="date"
          label="Au"
          :hint="`Par défaut : ${dateLabel(defaultEndDate)}`"
          label-visible
          data-testid="iq-chart-end-date"
        />
      </div>
      <div class="fr-col-12 fr-col-md-4">
        <DsfrSelect data-testid="iq-chart-groupby-select" label="Regrouper par" :options="groupOptions" v-model="groupBy" />
      </div>
    </div>
  </StatisticsChart>
</template>
