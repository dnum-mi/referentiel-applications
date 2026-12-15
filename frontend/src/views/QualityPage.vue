<script setup lang="ts">
import ApplicationsChart from "@/components/stats/ApplicationsChart.vue";
import ApplicationsIqChart from "@/components/stats/ApplicationsIqChart.vue";
import GlobalStats from "@/components/stats/GlobalStats.vue";
import IqChart from "@/components/stats/IqChart.vue";
</script>

<template>
  <div class="fr-container" data-testid="quality-page">
    <h1 data-testid="quality-page-title">Qualité générale</h1>
    <GlobalStats class="fr-mb-6w" data-testid="quality-global-stats" />
    <ApplicationsIqChart class="fr-mb-6w" data-testid="quality-iq-chart" />
    <ApplicationsChart class="fr-mb-6w" data-testid="quality-applications-chart" />
    <IqChart data-testid="quality-iq-trend-chart" />
  </div>
</template>
