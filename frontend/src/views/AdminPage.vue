<script setup lang="ts">
import AdminUsersTab from "@/components/admin/AdminUsersTab.vue";
import AdminTagsTab from "@/components/admin/AdminTagsTab.vue";
import AdminBatchData from "@/components/admin/AdminBatchData.vue";
import AdminOrganizationsTab from "@/components/admin/AdminOrganizationsTab.vue";
import AdminActorTypesTab from "@/components/admin/AdminActorTypesTab.vue";
import AdminActorsTab from "@/components/admin/AdminActorsTab.vue";
import { computed, markRaw, type Component, type VNode } from "vue";
import { useRoute, useRouter } from "vue-router";
import AdminPermsMatrixTab from "@/components/admin/AdminPermsMatrixTab.vue";
import AdminRoleTypesTab from "@/components/admin/AdminRoleTypesTab.vue";
import PermissionDiagnosticTab from "@/components/admin/PermissionDiagnosticTab.vue";
import AdminLabelSourcesTab from "@/components/admin/AdminLabelSourcesTab.vue";
import AdminMditCampaignsTab from "@/components/admin/AdminMditCampaignsTab.vue";
import AdminTokensTab from "@/components/admin/AdminTokensTab.vue";
import AdminBusinessDivisionsTab from "@/components/admin/AdminBusinessDivisionsTab.vue";
import AdminCorrelationsTab from "@/components/admin/AdminCorrelationsTab.vue";
import AdminEmailLogsTab from "@/components/admin/AdminEmailLogsTab.vue";
import AdminQualityCampaignsTab from "@/components/admin/AdminQualityCampaignsTab.vue";
import AdminActionLogsTab from "@/components/admin/AdminActionLogsTab.vue";
import AdminHostingOptionsTab from "@/components/admin/AdminHostingOptionsTab.vue";
import { Permission } from "@/client";
import { useUserStore } from "@/stores/userStore";

type AdminThemeId = "users" | "rights" | "campaigns" | "management";

interface AdminTheme {
  id: AdminThemeId;
  title: string;
  description: string;
}

interface DsfrTab {
  title: string;
  icon?: string;
  tabId: string;
  panelId: string;
  component: Component;
  themeId: AdminThemeId;
  /**
   * Permissions autorisant l'accès à l'onglet (OR) — par défaut `GlobalAdminManage` seul.
   *
   * #2446 : le défaut est l'administration GLOBALE. Un administrateur ayant un périmètre
   * organisationnel ne conserve que les onglets explicitement ouverts à `AdminPanelManage`
   * (utilisateurs, acteurs) ou à une capacité de campagne qui lui a été déléguée (#2608) — les
   * seuls dont le contenu se découpe par périmètre ou peut être délégué indépendamment.
   */
  permissions?: Permission[];
}

const props = defineProps<{ initialTab?: string }>();
const userStore = useUserStore();
const router = useRouter();
const route = useRoute();

// Regroupement thématique (#2419) : la liste à plat de 14 onglets nuisait à la lisibilité.
const themes: AdminTheme[] = [
  {
    id: "users",
    title: "Utilisateurs",
    description: "Utilisateurs, organisations, acteurs et directions métier.",
  },
  {
    id: "rights",
    title: "Droits",
    description: "Types de rôles, types d’acteurs, matrice des permissions et diagnostic des droits.",
  },
  {
    id: "campaigns",
    title: "Campagnes",
    description: "Dette IT, mise en qualité et revue datasteward.",
  },
  {
    id: "management",
    title: "Gestion",
    description: "Tags, sources, plateformes d'hébergement, tokens, batchs de données et journal des actions.",
  },
];

const allTabs: DsfrTab[] = [
  {
    title: "Gestion des utilisateurs",
    icon: "ri-user-settings-line",
    tabId: "tab-users",
    panelId: "panel-users",
    component: markRaw(AdminUsersTab),
    themeId: "users",
    // #2446 : liste filtrée par le périmètre de l'administrateur côté API.
    permissions: [Permission.ADMIN_PANEL_MANAGE],
  },
  {
    title: "Gestion des organisations",
    icon: "ri-building-line",
    tabId: "tab-organizations",
    panelId: "panel-organizations",
    component: markRaw(AdminOrganizationsTab),
    themeId: "users",
  },
  {
    title: "Gestion des acteurs",
    icon: "ri-team-line",
    tabId: "tab-actors",
    panelId: "panel-actors",
    component: markRaw(AdminActorsTab),
    themeId: "users",
    // #2446 : liste filtrée par le périmètre de l'administrateur côté API.
    permissions: [Permission.ADMIN_PANEL_MANAGE],
  },
  {
    title: "Directions métier",
    icon: "ri-organization-chart",
    tabId: "tab-business-divisions",
    panelId: "panel-business-divisions",
    component: markRaw(AdminBusinessDivisionsTab),
    themeId: "users",
  },
  {
    title: "Types de rôles",
    icon: "ri-shield-keyhole-line",
    tabId: "tab-role-types",
    panelId: "panel-role-types",
    component: markRaw(AdminRoleTypesTab),
    themeId: "rights",
  },
  {
    title: "Types d’acteurs",
    icon: "ri-user-star-line",
    tabId: "tab-actor-types",
    panelId: "panel-actor-types",
    component: markRaw(AdminActorTypesTab),
    themeId: "rights",
  },
  {
    title: "Matrice des permissions",
    icon: "ri-shield-user-line",
    tabId: "tab-app-perms-matrix",
    panelId: "panel-app-perms-matrix",
    component: markRaw(AdminPermsMatrixTab),
    themeId: "rights",
  },
  {
    title: "Diagnostic des droits",
    icon: "ri-search-eye-line",
    tabId: "tab-permission-diagnostic",
    panelId: "panel-permission-diagnostic",
    component: markRaw(PermissionDiagnosticTab),
    themeId: "rights",
  },
  {
    title: "Campagnes dette IT",
    icon: "ri-calendar-event-line",
    tabId: "tab-mdit-campaigns",
    panelId: "panel-mdit-campaigns",
    component: markRaw(AdminMditCampaignsTab),
    themeId: "campaigns",
    // #2608 : MditCampaignManage n'est pas incluse dans le socle ADMIN — accordée explicitement,
    // délégable à un non-admin comme QualityCampaignManage.
    permissions: [Permission.MDIT_CAMPAIGN_MANAGE],
  },
  {
    title: "Campagnes de mise en qualité",
    icon: "ri-mail-send-line",
    tabId: "tab-quality-campaigns",
    panelId: "panel-quality-campaigns",
    component: markRaw(AdminQualityCampaignsTab),
    themeId: "campaigns",
    // Délégable à un non-admin (#2282). #2446/#2608 : la capacité dédiée est désormais la SEULE
    // porte d'entrée — jamais via AdminPanelManage ni GlobalAdminManage — un administrateur de
    // périmètre comme global ne l'a que si elle lui a été déléguée explicitement (couche 2).
    permissions: [Permission.QUALITY_CAMPAIGN_MANAGE],
  },
  {
    title: "Revue datasteward",
    icon: "ri-git-merge-line",
    tabId: "tab-correlations",
    panelId: "panel-correlations",
    component: markRaw(AdminCorrelationsTab),
    themeId: "campaigns",
    // Pas de `permissions` : le défaut du filtre ci-dessous est GlobalAdminManage, qui est
    // exactement ce qu'exigent les endpoints de revue des corrélations — réservé aux admins
    // GLOBAUX, un admin de périmètre n'a pas de vision transverse pertinente pour arbitrer des
    // suggestions de corrélation, qui peuvent porter sur des applications hors de son périmètre.
  },
  {
    title: "Gestion des tags",
    icon: "ri-price-tag-line",
    tabId: "tab-tags",
    panelId: "panel-tags",
    component: markRaw(AdminTagsTab),
    themeId: "management",
  },
  {
    title: "Gestion des sources",
    icon: "ri-database-2-line",
    tabId: "tab-label-sources",
    panelId: "panel-label-sources",
    component: markRaw(AdminLabelSourcesTab),
    themeId: "management",
  },
  {
    title: "Plateformes d'hébergement",
    icon: "ri-server-line",
    tabId: "tab-hosting-options",
    panelId: "panel-hosting-options",
    component: markRaw(AdminHostingOptionsTab),
    themeId: "management",
    // Pas de `permissions` : catalogue partagé par toutes les applications, dont les écritures
    // exigent GlobalAdminManage côté API (#2369, #2446).
  },
  {
    title: "Gestion des tokens",
    icon: "ri-key-2-line",
    tabId: "tab-tokens",
    panelId: "panel-tokens",
    component: markRaw(AdminTokensTab),
    themeId: "management",
  },
  {
    title: "Batch de données",
    icon: "ri-stack-line",
    tabId: "batch-data",
    panelId: "panel-batch-data",
    component: markRaw(AdminBatchData),
    themeId: "management",
  },
  {
    title: "Historique des e-mails",
    icon: "ri-mail-line",
    tabId: "tab-email-logs",
    panelId: "panel-email-logs",
    component: markRaw(AdminEmailLogsTab),
    themeId: "management",
  },
  {
    title: "Journal des actions",
    icon: "ri-history-line",
    tabId: "tab-action-logs",
    panelId: "panel-action-logs",
    component: markRaw(AdminActionLogsTab),
    themeId: "management",
    // Pas de `permissions` : couvre TOUTES les routes mutantes (acteurs, utilisateurs,
    // permissions…), plus sensible que les autres onglets — réservé à GlobalAdminManage.
  },
];

// Un utilisateur délégué uniquement QualityCampaignManage/MditCampaignManage atteint
// /administration (cf. router) mais ne doit voir que l'onglet couvert par cette permission, pas
// le reste du panneau admin. Même mécanique pour l'administrateur de périmètre (#2446) : il n'a
// pas `GlobalAdminManage`, donc le défaut ci-dessous ne lui laisse que les onglets explicitement
// ouverts (Utilisateurs, Acteurs) et ceux couverts par une capacité qui lui a été déléguée.
const tabs = computed(() => allTabs.filter((tab) => userStore.hasPermissions(tab.permissions ?? [Permission.GLOBAL_ADMIN_MANAGE])));

// Une tuile ne décrit que les onglets accessibles. Un groupe vide disparaît.
const visibleThemes = computed(() =>
  themes
    .map((theme) => {
      const visible = tabs.value.filter((tab) => tab.themeId === theme.id);
      const total = allTabs.filter((tab) => tab.themeId === theme.id).length;
      const description = visible.length === total ? theme.description : `${visible.map((tab) => tab.title).join(", ")}.`;
      return { ...theme, tabs: visible, description };
    })
    .filter((theme) => theme.tabs.length > 0),
);

// L’URL pilote aussi le retour arrière. Un onglet inconnu ou interdit ne doit jamais être monté.
const currentTab = computed(() => tabs.value.find((tab) => tab.tabId === props.initialTab) ?? tabs.value[0]);

function selectTab(tab: DsfrTab) {
  if (tab === currentTab.value) return;
  void router.push({ query: { ...route.query, tab: tab.tabId, roleTypeId: undefined } });
}

// Le DSFR révèle l’onglet lors d’un changement de sélection, mais pas à l’ouverture d’un lien direct.
// Au montage de chaque barre, centrer l’onglet sans déplacer le focus ni faire défiler la page.
function revealSelectedTab({ el }: VNode) {
  const list = (el as HTMLElement).querySelector<HTMLElement>('[role="tablist"]')!;
  const selected = list.querySelector<HTMLElement>('[aria-selected="true"]')!;
  const tab = selected.getBoundingClientRect();
  list.scrollLeft += tab.left - list.getBoundingClientRect().left + (tab.width - list.clientWidth) / 2;
}
</script>

<template>
  <div class="fr-container admin-page-container">
    <div class="fr-grid-row fr-grid-row--gutters fr-mb-3w" data-testid="admin-theme-tiles">
      <div v-for="theme in visibleThemes" :key="theme.id" class="fr-col-12 fr-col-sm-6 fr-col-lg-3">
        <div
          class="fr-tile fr-tile--sm fr-tile--horizontal fr-tile--no-icon fr-p-2w fr-p-sm-3w fr-enlarge-button admin-theme-tile"
          :class="{ 'admin-theme-tile--active': theme.id === currentTab.themeId }"
        >
          <div class="fr-tile__body">
            <div class="fr-tile__content">
              <h2 class="fr-tile__title">
                <button
                  type="button"
                  class="fr-tile__link"
                  :aria-pressed="theme.id === currentTab.themeId"
                  :aria-describedby="`admin-theme-description-${theme.id}`"
                  :data-testid="`admin-theme-tile-${theme.id}`"
                  @click="selectTab(theme.tabs[0])"
                >
                  {{ theme.title }}
                  <span v-if="theme.id === currentTab.themeId" class="fr-icon-check-line fr-icon--sm" aria-hidden="true"></span>
                </button>
              </h2>
              <p :id="`admin-theme-description-${theme.id}`" class="fr-tile__desc fr-text--sm">{{ theme.description }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Chaque groupe garde ses propres indices DSFR et les saisies de ses onglets, dont le brouillon de la matrice. -->
    <KeepAlive v-for="theme in visibleThemes" :key="theme.id">
      <DsfrTabs
        v-if="theme.id === currentTab.themeId"
        :model-value="theme.tabs.indexOf(currentTab)"
        tab-list-name="Administration"
        :tab-titles="theme.tabs"
        data-testid="admin-tabs"
        style="--tabs-height: auto"
        @vue:mounted="revealSelectedTab"
        @update:model-value="selectTab(theme.tabs[$event])"
      >
        <DsfrTabContent
          v-for="tab in theme.tabs"
          :key="tab.panelId"
          :panel-id="tab.panelId"
          :tab-id="tab.tabId"
          :aria-hidden="tab !== currentTab"
          :data-testid="tab.panelId"
        >
          <KeepAlive>
            <component :is="tab.component" v-if="tab === currentTab" />
          </KeepAlive>
        </DsfrTabContent>
      </DsfrTabs>
    </KeepAlive>
  </div>
</template>

<style scoped>
/* fr-container passe à 1.5rem de marge dès sm — trop large ici : on la réduit uniformément.
On retire aussi le max-width (78rem dès xl) pour occuper toute la largeur disponible. */
.admin-page-container {
  max-width: none;
  padding-left: 0.5rem;
  padding-right: 0.5rem;
}

/* À partir de lg, les gouttières DSFR des tuiles passent à 0,75 rem de chaque côté. */
@media (min-width: 62em) {
  .admin-page-container {
    padding-inline: 0.75rem;
  }
}

.admin-theme-tile {
  width: 100%;
  border: none;
  appearance: none;
  font: inherit;
  cursor: pointer;
}

.admin-theme-tile--active {
  background-color: var(--background-contrast-blue-france);
  box-shadow:
    inset 0 0 0 1px var(--border-plain-blue-france),
    inset 0 -0.25rem 0 0 var(--background-action-high-blue-france);
}
</style>
