<script setup lang="ts">
import { DsfrAccordionsGroup } from "@gouvminint/vue-dsfr";
import type { APP_PERMISSIONS, ApplicationWithPerms } from "@/models/Application";
import { routeNames } from "@/router/route-names";
import { useMediaQuery } from "@vueuse/core";
import type { Component } from "vue";
import { onBeforeMount, ref, watch, markRaw } from "vue";
import { useRoute, useRouter } from "vue-router";

import ActorManager from "./actor/ActorTab.vue";
import TechnologyTab from "./technology/TechnologyTab.vue";
import ApplicationMetadatasTab from "./ApplicationMetadatasTab.vue";
import ApplicationReportsTab from "./ApplicationReportsTab.vue";
import CompliancesAccordionManager from "./compliances/CompliancesAccordionManager.vue";
import InformationsGenerales from "./InformationsGenerales.vue";
import Links from "./LinksTab.vue";
import Quality from "./QualityTab.vue";
import Relationships from "./RelationshipsTab.vue";
import StatusTab from "./StatusTab.vue";

import { BREAKPOINTS } from "@/constants/breakpoint";
import { useUserStore } from "@/stores/userStore";
import type { Tab } from "@/utils/types";
import { hasQualityIndex } from "@/utils/quality";
import { Permission } from "@/client";
import DataApplicationTab from "./data-application/DataApplicationTab.vue";

const props = defineProps<{ application: ApplicationWithPerms }>();
const emit = defineEmits<{
  (e: "update:application"): void;
  (e: "errorMessage", message: string): void;
}>();
const userStore = useUserStore();

// Local reactive state
const application = ref<ApplicationWithPerms>(props.application);
const activeTab = ref(0);
const route = useRoute();
const router = useRouter();

const isMobile = useMediaQuery(`(max-width: ${BREAKPOINTS.MOBILE_MAX}px)`);

function updateApplication() {
  emit("update:application");
}

// Tabs definition — keep the same shape, but ensure errorKey is keyof errorMessages
const tabs = ref<
  (Tab<Record<string, never>> & {
    component: Component;
    requiredPerms: APP_PERMISSIONS[];
  })[]
>([
  {
    title: "Informations générales",
    icon: "ri-checkbox-circle-line",
    tabId: "tab-infos",
    panelId: "panel-infos",
    component: markRaw(InformationsGenerales), // mark as raw to avoid unnecessary reactivity on a component
    requiredPerms: [Permission.APP_READ],
  },
  {
    title: "Liens",
    icon: "ri-links-line",
    tabId: "tab-links",
    panelId: "panel-links",
    component: markRaw(Links),
    requiredPerms: [Permission.LINK_READ],
  },
  {
    title: "Conformités",
    icon: "ri-shield-check-line",
    tabId: "tab-compliances",
    panelId: "panel-compliances",
    component: markRaw(CompliancesAccordionManager),
    requiredPerms: [Permission.COMPLIANCE_READ],
  },
  {
    title: "Acteurs",
    icon: "ri-team-line",
    tabId: "tab-actors",
    panelId: "panel-actors",
    component: markRaw(ActorManager),
    requiredPerms: [Permission.ACTOR_READ],
  },
  {
    // #2413 : au pluriel, comme l'entrée de menu du même nom.
    title: "Technologies",
    icon: "ri-stack-line",
    tabId: "tab-technologies",
    panelId: "panel-technologies",
    component: markRaw(TechnologyTab),
    requiredPerms: [Permission.TECHNOLOGY_READ],
  },
  {
    title: "Relations",
    icon: "ri-node-tree",
    tabId: "tab-relations",
    panelId: "panel-relations",
    component: markRaw(Relationships),
    requiredPerms: [Permission.RELATION_READ],
  },
  {
    title: "Données",
    icon: "ri-database-line",
    tabId: "tab-data",
    panelId: "panel-data",
    component: markRaw(DataApplicationTab),
    requiredPerms: [Permission.DATA_READ],
  },
  {
    title: "Statuts",
    icon: "ri-time-line",
    tabId: "tab-statuses",
    panelId: "panel-statuses",
    component: markRaw(StatusTab),
    requiredPerms: [Permission.APP_READ],
  },
  {
    title: "Signalements",
    icon: "ri-edit-line",
    tabId: "tab-reports",
    panelId: "panel-reports",
    component: markRaw(ApplicationReportsTab),
    requiredPerms: [],
  },
  {
    title: "Modifications",
    icon: "ri-file-list-2-line",
    tabId: "tab-modifications",
    panelId: "panel-modifications",
    component: markRaw(ApplicationMetadatasTab),
    requiredPerms: [Permission.METADATA_READ],
  },
  {
    title: "Qualité",
    icon: "ri-bar-chart-line",
    tabId: "tab-quality",
    panelId: "panel-quality",
    component: markRaw(Quality),
    requiredPerms: [Permission.COMPLIANCE_READ, Permission.ACTOR_READ, Permission.LINK_READ, Permission.APP_READ],
  },
]);
const tabsStyle = ref({ "--tabs-height": "auto" });

// Read tab from URL using tabId (string) — more stable than using numeric index
onBeforeMount(async () => {
  // filter tabs based on permissions
  tabs.value = tabs.value.filter((tab) => {
    return userStore.hasPermissions(tab.requiredPerms, Array.from(props.application.myPerms));
  });

  // no IQ (application décommissionnée/supprimée) : l'onglet Qualité n'a pas de sens
  if (!hasQualityIndex(props.application)) {
    tabs.value = tabs.value.filter((tab) => tab.tabId !== "tab-quality");
  }

  // Read requested tab from URL params after filtering
  const raw = Array.isArray(route.params.tab) ? route.params.tab[0] : route.params.tab;
  if (raw) {
    const idx = tabs.value.findIndex((t) => t.tabId === raw);
    if (idx !== -1) activeTab.value = idx;
  }

  // clamp activeTab to valid range
  if (activeTab.value >= tabs.value.length) activeTab.value = Math.max(0, tabs.value.length - 1);
});

// keep props -> local ref in sync
watch(
  () => props.application,
  (newVal) => {
    application.value = newVal;
  },
);

// write tabId (not index) to URL to keep it stable
watch(
  () => activeTab.value,
  (newIdx) => {
    const tabId = tabs.value[newIdx]?.tabId;
    if (tabId) {
      return router.replace({
        name: routeNames.PROFILEAPP,
        params: { id: route.params.id, tab: tabId },
      });
    }
  },
);

watch(
  () => route.params.tab,
  (raw) => {
    const tabId = Array.isArray(raw) ? raw[0] : raw;
    if (!tabId) return;
    const idx = tabs.value.findIndex((t) => t.tabId === tabId);
    if (idx !== -1 && idx !== activeTab.value) {
      activeTab.value = idx;
    }
  },
);
</script>

<template>
  <DsfrTabs
    v-if="!isMobile"
    v-model="activeTab"
    tab-list-name="Informations sur l'application"
    :tab-titles="tabs"
    :style="tabsStyle"
    data-testid="application-tabs"
  >
    <template v-for="(tab, index) in tabs" :key="tab.panelId">
      <DsfrTabContent :tab-id="tab.tabId" :panel-id="tab.panelId" :data-testid="`application-tab-content-${tab.tabId}`">
        <!-- lazy mount the component to avoid mounting heavy components until the tab is active -->
        <KeepAlive>
          <component
            v-if="activeTab === index"
            :is="tab.component"
            :application="application"
            :data-testid="`application-tab-component-${tab.tabId}`"
            @update:application="updateApplication"
          />
        </KeepAlive>
      </DsfrTabContent>
    </template>
  </DsfrTabs>

  <div v-else>
    <h2 class="fr-h4 fr-mb-2w">Informations sur l'application</h2>
    <!--
      #2528 : sur mobile, l'accordéon ouvert suit `activeTab`, donc l'onglet demandé par l'URL
      (`/applications/:id/tab-technologies` depuis la vue transverse) : auparavant le lien
      arrivait sur une fiche entièrement repliée.
    -->
    <DsfrAccordionsGroup v-model="activeTab" class="fr-accordions-group">
      <DsfrAccordion v-for="(tab, index) in tabs" :key="tab.tabId" :title="tab.title" :id="`accordion-${tab.panelId}`">
        <component
          v-if="tab.component !== Relationships || activeTab === index"
          :is="tab.component"
          :application="application"
          :data-testid="`application-tab-component-${tab.tabId}`"
          :is-mobile="isMobile"
          @update:application="updateApplication"
        />
      </DsfrAccordion>
    </DsfrAccordionsGroup>
  </div>
</template>

<style scoped>
.fr-tabs {
  box-shadow: none;
}
</style>
