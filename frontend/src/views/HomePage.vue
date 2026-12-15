<script setup lang="ts">
import SearchHeader from "@/components/search/SearchHeader.vue";
import { routeNames } from "@/router/route-names";
import { useUserStore } from "@/stores/userStore";

const userStore = useUserStore();
</script>

<template>
  <div class="fr-container fr-py-md-5w">
    <h1 class="fr-pt-2w" data-testid="home-title">Le référentiel des applications</h1>
    <p class="fr-col-md-9 fr-text--lead" data-testid="home-introduction">
      Découvrez à quoi sert chaque application du ministère et qui contacter.
    </p>
    <SearchHeader v-if="userStore.hasApplicationAccess" class="home-search" />
    <RouterLink
      v-else-if="!userStore.authenticated"
      :to="{ name: routeNames.SIGNIN }"
      class="fr-btn fr-icon-lock-line fr-btn--icon-left fr-hidden-lg"
    >
      Se connecter
    </RouterLink>
  </div>
</template>

<style scoped>
.home-search {
  justify-content: flex-start;
  margin: 0 0 1rem;
}
</style>
