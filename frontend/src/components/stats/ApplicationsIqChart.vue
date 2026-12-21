<script setup lang="ts">
import { ref, onMounted, computed } from "vue";
import type { CountByIqDto } from "@/client/types.gen";
import { useStatisticsStore } from "@/stores/statisticsStore";
import StatisticsChart from "./StatisticsChart.vue";
import type { TableColumn } from "@/types/table";
import { iqDistribution } from "@/utils/iq-distribution";

const isLoading = ref(true);
const errorMessage = ref("");
const countApplicationsByIq = ref<CountByIqDto[]>([]);
const distribution = computed(() => iqDistribution(countApplicationsByIq.value));

const tableColumns: TableColumn[] = [
  { field: "iq", header: "Tranche d'IQ", sortable: false },
  { field: "total", header: "Nombre d'applications", sortable: false },
];

const statisticsStore = useStatisticsStore();
onMounted(async () => {
  try {
    countApplicationsByIq.value = await statisticsStore.countApplicationsByIq();
  } catch {
    errorMessage.value = "Erreur lors du chargement des données";
  } finally {
    isLoading.value = false;
  }
});
</script>

<template>
  <StatisticsChart
    id="applications-iq-chart"
    type="bar"
    title="Répartition des applications par IQ"
    description="Répartition par tranches de 5 points de l’indice de qualité (IQ), arrondi à l’entier le plus proche. Chaque barre indique le nombre d’applications dans la tranche."
    caption="Répartition des applications par tranche d’IQ arrondi"
    :columns="tableColumns"
    :rows="distribution"
    :loading="isLoading"
    :error="errorMessage"
    horizontal
  />
</template>
