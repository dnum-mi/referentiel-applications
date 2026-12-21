<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useElementSize } from "@vueuse/core";
import StatisticsChartTable from "./StatisticsChartTable.vue";
import type { TableColumn } from "@/types/table";
import "@gouvfr/dsfr-chart/BarChart.css";
import "@gouvfr/dsfr-chart/LineChart.css";

const props = defineProps<{
  id: string;
  type: "bar" | "line";
  title: string;
  description: string;
  caption: string;
  columns: TableColumn[];
  rows: Record<string, number | string>[];
  loading: boolean;
  error?: string | null;
  horizontal?: boolean;
}>();

const viewMode = ref<"chart" | "table">("chart");
const viewOptions = [
  { label: "Graphique", value: "chart" },
  { label: "Tableau", value: "table" },
];
const chartReady = ref(false);
const chartFailed = ref(false);
const container = ref<HTMLElement>();
const { width } = useElementSize(container);
const height = computed(() => (props.horizontal ? 28 * props.rows.length : Math.min(360, Math.max(240, width.value / 3))));
const x = computed(() => JSON.stringify([props.rows.map((row) => row[props.columns[0].field])]));
const y = computed(() => JSON.stringify([props.rows.map((row) => row[props.columns[1].field])]));
const series = computed(() => JSON.stringify([props.columns[1].header]));
const hasData = computed(() => !props.loading && !props.error && props.rows.length > 0);

onMounted(async () => {
  try {
    if (props.type === "bar") await import("@gouvfr/dsfr-chart/BarChart");
    else await import("@gouvfr/dsfr-chart/LineChart");
    chartReady.value = true;
  } catch {
    chartFailed.value = true;
  }
});
</script>

<template>
  <section ref="container" :aria-labelledby="`${id}-title`">
    <h2 :id="`${id}-title`">{{ title }}</h2>
    <p :id="`${id}-desc`">{{ description }}</p>
    <slot />
    <output v-if="loading" :data-testid="`${id}-loading`">Chargement…</output>
    <div v-else-if="error" role="alert" :data-testid="`${id}-error`">{{ error }}</div>
    <output v-else-if="!rows.length" :data-testid="`${id}-no-data`">Aucune donnée disponible pour la période sélectionnée.</output>
    <div v-else-if="chartFailed" role="alert" :data-testid="`${id}-render-error`">
      Impossible d’afficher le graphique. Les données restent disponibles dans le tableau.
    </div>
    <DsfrSegmentedSet
      v-if="!chartFailed"
      v-model="viewMode"
      :name="`${id}-view`"
      :legend="`Mode d’affichage – ${title}`"
      :options="viewOptions"
      class="fr-segmented--no-legend fr-mb-2w"
      :disabled="!hasData"
      :data-testid="`${id}-toggle-view`"
    />
    <figure
      v-show="hasData && !chartFailed && viewMode === 'chart'"
      :id="`${id}-figure`"
      class="fr-m-0"
      role="figure"
      :aria-label="description"
    >
      <figcaption class="fr-sr-only">{{ description }}</figcaption>
      <div
        role="img"
        :aria-labelledby="`${id}-title`"
        :aria-describedby="`${id}-desc ${id}-fallback`"
        :aria-details="`${id}-data`"
        :data-testid="`${id}-canvas`"
      >
        <span :id="`${id}-fallback`" class="fr-sr-only">Sélectionnez « Tableau » pour consulter les valeurs.</span>
        <component
          :is="type === 'bar' ? 'bar-chart' : 'line-chart'"
          v-if="chartReady && hasData && !chartFailed"
          aria-hidden="true"
          class="statistics-plot"
          :x="x"
          :y="y"
          :name="series"
          :horizontal="horizontal ? 'true' : undefined"
          :aspect-ratio="width ? width / height : 1"
          selected-palette="default"
          :y-min="type === 'line' ? '0' : undefined"
          :y-max="type === 'line' ? '100' : undefined"
          :unit-tooltip="type === 'line' ? '%' : 'applications'"
          @chart-error="chartFailed = true"
        />
      </div>
    </figure>
    <StatisticsChartTable
      v-show="hasData && (chartFailed || viewMode === 'table')"
      :id="`${id}-data`"
      :caption="caption"
      :columns="columns"
      :rows="rows"
      :data-testid="`${id}-table`"
    />
  </section>
</template>

<style scoped>
.statistics-plot {
  display: block;
  position: relative;
}
</style>
