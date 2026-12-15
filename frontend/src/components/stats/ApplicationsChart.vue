<script setup lang="ts">
import { ref, onMounted, computed } from "vue";
import type { CountByMonthDto } from "@/client/types.gen";
import { useStatisticsStore } from "@/stores/statisticsStore";
import StatisticsChart from "./StatisticsChart.vue";
import type { TableColumn } from "@/types/table";

const isLoading = ref(true);
const errorMessage = ref("");
const applicationsByMonth = ref<CountByMonthDto[]>([]);

const tableColumns: TableColumn[] = [
  { field: "mois", header: "Mois", sortable: false },
  { field: "total", header: "Nombre d'applications", sortable: false },
];

const tableRows = computed(() =>
  applicationsByMonth.value.map(({ month, total }) => ({
    mois: new Date(month).toLocaleString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }),
    total,
  })),
);

const statisticsStore = useStatisticsStore();
onMounted(async () => {
  try {
    applicationsByMonth.value = await statisticsStore.countApplicationsByMonth();
  } catch {
    errorMessage.value = "Erreur lors du chargement des données";
  } finally {
    isLoading.value = false;
  }
});
</script>

<template>
  <StatisticsChart
    id="applications-chart"
    type="bar"
    title="Nombre d'applications référencées"
    description="Évolution mensuelle du nombre d’applications référencées. Chaque barre indique l’effectif du mois."
    caption="Nombre d’applications référencées par mois"
    :columns="tableColumns"
    :rows="tableRows"
    :loading="isLoading"
    :error="errorMessage"
  />
</template>
