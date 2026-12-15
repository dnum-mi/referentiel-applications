<script setup lang="ts">
import { ref, useId } from "vue";
import type { Ref } from "vue";
import { onClickOutside } from "@vueuse/core";
import { useRouter } from "vue-router";
import { useUserStore } from "@/stores/userStore";
import { useApplicationStore } from "@/stores/applicationStore";
import { useApplicationSearch } from "@/composables/use-application-search";
import type { Filters } from "@/composables/use-application-search";
import { useColumnPreferences } from "@/composables/use-column-preferences";
import { useToasterStore } from "@/stores/toasterStore";
import { routeNames } from "@/router/route-names";
import ReportModal from "@/components/modal/ReportModal.vue";
import CreateQualityCampaignModal from "@/components/modal/CreateQualityCampaignModal.vue";
import GristSyncModal from "@/components/modal/GristSyncModal.vue";
import ColumnCustomization from "@/components/ColumnCustomization.vue";
import { FeatureId, Permission, type GristColumnField } from "@/client";
import { useBetaFeatures } from "@/composables/use-beta-features";
import BetaBadge from "@/components/BetaBadge.vue";

const router = useRouter();
const userStore = useUserStore();
const applicationStore = useApplicationStore();
const { filters, total, isLoading, isSearchPending, error, filtersToQuery } = useApplicationSearch();
const { availableColumns, visibleColumns } = useColumnPreferences();
const toaster = useToasterStore();
const { canAccess, isBeta, authorize, refreshAccess } = useBetaFeatures();

const actionsRoot = ref<HTMLElement | null>(null);
const otherActionsId = `catalogue-actions-${useId()}`;
const otherActionsButton = ref<{ focus: () => void } | null>(null);
const otherActionsOpen = ref(false);
const hasExports = computed(() => canAccess(FeatureId.CATALOGUE_EXCEL_EXPORT) || canAccess(FeatureId.CATALOGUE_HTML_EXPORT));

function closeOtherActions(event: KeyboardEvent) {
  if (!otherActionsOpen.value || (event.target instanceof Element && event.target.closest("dialog"))) return;
  otherActionsOpen.value = false;
  otherActionsButton.value?.focus();
}

const isReportMissingOpen = ref(false);
const isCreateCampaignOpen = ref(false);
const isGristSyncOpen = ref(false);

function dismissOtherActions(event: MouseEvent | FocusEvent) {
  if (isGristSyncOpen.value || isCreateCampaignOpen.value) return;
  if (event instanceof FocusEvent && (!(event.relatedTarget instanceof Node) || actionsRoot.value?.contains(event.relatedTarget))) return;
  otherActionsOpen.value = false;
}

onClickOutside(actionsRoot, dismissOtherActions, { ignore: ["a[download]"] });

const reportStatusMessage = ref("");
type ExportFormat = "Excel" | "ExcelView" | "HTML";
const exportFormat = ref<ExportFormat | null>(null);
const exportFormatLabel = computed(() => (exportFormat.value === "ExcelView" ? "Excel de la vue" : exportFormat.value));

let lastFocusedElement: Element | null = null;

function createModalHandlers(isOpen: Ref<boolean>) {
  const open = () => {
    lastFocusedElement = document.activeElement;
    isOpen.value = true;
  };
  const close = () => {
    isOpen.value = false;
    if (lastFocusedElement instanceof HTMLElement) {
      lastFocusedElement.focus();
    }
  };
  return { open, close };
}

const { open: openReport, close: closeReport } = createModalHandlers(isReportMissingOpen);
const { open: openCreateCampaign, close: closeCreateCampaign } = createModalHandlers(isCreateCampaignOpen);
const { open: openGristSync, close: closeGristSync } = createModalHandlers(isGristSyncOpen);

function captureExcelView() {
  const { page: _page, pageSize: _pageSize, ...currentSelection } = filters.value;
  // Les filtres sont plats ; copier les tableaux accepte aussi leurs proxys Vue.
  const selection = Object.fromEntries(
    Object.entries(currentSelection).map(([key, value]) => [key, Array.isArray(value) ? [...value] : value]),
  ) as Filters;
  return { selection, columns: visibleColumns.value.map(({ field }) => field as GristColumnField) };
}

async function exportApplications(format: ExportFormat) {
  const isView = format === "ExcelView";
  const feature = format === "HTML" ? FeatureId.CATALOGUE_HTML_EXPORT : FeatureId.CATALOGUE_EXCEL_EXPORT;
  if (exportFormat.value || !hasExportPermissions.value || !canAccess(feature) || (isView && !canExportExcelView.value)) return;
  const view = isView ? captureExcelView() : undefined;
  exportFormat.value = format;
  try {
    if (!(await authorize(feature, [Permission.DATA_EXPORT]))) return;
    if (view) {
      const { selection } = view;
      // La sélection correspond au clic et les droits à la session revalidée.
      const allowed = new Set(availableColumns.value.map(({ field }) => field));
      const columns = view.columns.filter((field) => allowed.has(field));
      if (!columns.length) return;
      const cataloguePath = router.resolve({ name: routeNames.SEARCHAPP, query: filtersToQuery(selection) }).href;
      await applicationStore.downloadExcel(selection, { columns, cataloguePath });
    } else if (format === "Excel") {
      // L'API exclut par défaut les fiches sans IQ, même sans filtre de recherche.
      await applicationStore.downloadExcel({ iq__isNull: true });
    } else {
      await applicationStore.downloadHtml(filters.value);
    }
  } catch (error) {
    await refreshAccess();
    console.error(`Erreur lors de l'exportation ${exportFormatLabel.value}`, error);
    toaster.addErrorMessage(`Une erreur est survenue lors de l'exportation ${exportFormatLabel.value}. Veuillez réessayer.`);
  } finally {
    exportFormat.value = null;
  }
}

const hasExportPermissions = computed(() => {
  return userStore.hasPermissions([Permission.DATA_EXPORT]);
});
const isSearchUpdating = computed(() => isSearchPending.value || isLoading.value);
const canExportExcelView = computed(() => !isSearchUpdating.value && !error.value && visibleColumns.value.length > 0);
const htmlExportLabel = computed(
  () =>
    `Exporter en HTML les applications correspondant aux filtres actuels${isBeta(FeatureId.CATALOGUE_HTML_EXPORT) ? " — fonctionnalité bêta" : ""}`,
);
const excelExportLabel = computed(
  () =>
    `Exporter la vue complète, un classeur de toutes les applications autorisées sans les filtres actuels${isBeta(FeatureId.CATALOGUE_EXCEL_EXPORT) ? " — fonctionnalité bêta" : ""}`,
);
const excelViewTitle = computed(() => {
  if (!visibleColumns.value.length) return "Sélectionnez au moins une colonne à exporter";
  if (isSearchUpdating.value || error.value) return "Les résultats doivent être actualisés avant d’exporter la vue";
  return "Exporter les colonnes affichées pour toutes les applications correspondant aux filtres actuels";
});
const excelViewText = "Exporter la vue filtrée";
const excelViewLabel = computed(() => {
  const count = isSearchUpdating.value || error.value ? "" : ` (${total.value} application${total.value === 1 ? "" : "s"})`;
  return `${excelViewText}${count}${isBeta(FeatureId.CATALOGUE_EXCEL_EXPORT) ? " — fonctionnalité bêta" : ""}`;
});

const hasGristSyncPermissions = computed(() => {
  return canAccess(FeatureId.GRIST_SYNC);
});

// La synchronisation utilise l'instance, la clé d'API et les documents du profil.
const isGristConfigured = computed(
  () => !!userStore.user?.gristUrl && !!userStore.user?.hasGristApiKey && (userStore.user?.gristDocIds?.length ?? 0) > 0,
);
const gristSyncHintId = `grist-sync-${useId()}-hint`;

const hasCreateApplicationsPermissions = computed(() => {
  return userStore.hasPermissions([Permission.CREATE_APPLICATION]);
});

const hasCreateGlobalReport = computed(() => {
  return userStore.hasPermissions([Permission.CREATE_GLOBAL_REPORT]);
});

// #2446/#2608 : seule la capacité dédiée QualityCampaignManage ouvre la gestion des campagnes —
// ni AdminPanelManage ni GlobalAdminManage ne l'accordent. Elle n'est jamais accordée par défaut,
// même à un administrateur global : un administrateur de périmètre comme global ne l'obtient que
// par délégation explicite (couche 2). Sans ce garde-fou, un bouton actif pourrait déclencher une
// action rejetée (403) par le backend, qui n'exige que QualityCampaignManage
// (quality-campaign.controller.ts).
const hasQualityCampaignPermissions = computed(() => {
  return userStore.hasPermissions([Permission.QUALITY_CAMPAIGN_MANAGE]);
});
</script>

<template>
  <div
    ref="actionsRoot"
    class="catalogue-actions"
    data-testid="application-search-actions"
    @keydown.esc="closeOtherActions"
    @focusout="dismissOtherActions"
  >
    <output aria-live="polite" class="sr-only">{{ reportStatusMessage }}</output>
    <output class="fr-sr-only" aria-live="polite" aria-atomic="true">{{
      exportFormatLabel ? `Préparation de l’export ${exportFormatLabel}…` : ""
    }}</output>

    <div class="actions">
      <DsfrButton
        secondary
        icon="fr-icon-add-line"
        type="button"
        :disabled="!hasCreateApplicationsPermissions"
        data-testid="create-application-btn"
        class="action-btn icon-left"
        @click="router.push({ name: routeNames.CREATEAPP })"
        title="Créer une application"
      >
        Créer une application
      </DsfrButton>

      <DsfrButton
        secondary
        icon="fr-icon-alert-line"
        aria-haspopup="dialog"
        :aria-controls="isReportMissingOpen ? 'fr-modal-1' : undefined"
        type="button"
        :disabled="!hasCreateGlobalReport"
        data-testid="report-missing-app"
        class="action-btn icon-left report-btn"
        @click="openReport"
        title="Signalement général (pour signaler une application manquante de façon globale)"
        aria-label="Faire un signalement pour une application manquante (signalement général)"
        :aria-expanded="isReportMissingOpen ? 'true' : 'false'"
      >
        Faire un signalement
      </DsfrButton>

      <DsfrButton
        ref="otherActionsButton"
        type="button"
        secondary
        class="action-btn"
        data-testid="catalogue-other-actions"
        :label="hasExports ? 'Exports, colonnes et autres actions' : 'Colonnes et autres actions'"
        :icon="otherActionsOpen ? 'fr-icon-arrow-up-s-line' : 'fr-icon-arrow-down-s-line'"
        icon-right
        :aria-expanded="otherActionsOpen"
        :aria-controls="otherActionsId"
        @click="otherActionsOpen = !otherActionsOpen"
      />
    </div>

    <div v-show="otherActionsOpen" :id="otherActionsId" class="other-actions">
      <DsfrButton
        v-if="canAccess(FeatureId.CATALOGUE_EXCEL_EXPORT)"
        icon="ri-file-excel-2-line"
        secondary
        data-testid="application-export-view-btn"
        class="action-btn icon-left"
        :disabled="!hasExportPermissions"
        :aria-disabled="!hasExportPermissions || !!exportFormat || !canExportExcelView"
        :aria-busy="exportFormat === 'ExcelView'"
        @click="exportApplications('ExcelView')"
        :aria-label="excelViewLabel"
        :title="excelViewTitle"
      >
        {{ excelViewText }}
        <BetaBadge v-if="isBeta(FeatureId.CATALOGUE_EXCEL_EXPORT)" aria-hidden="true" />
      </DsfrButton>

      <DsfrButton
        v-if="canAccess(FeatureId.CATALOGUE_EXCEL_EXPORT)"
        icon="ri-file-excel-2-line"
        secondary
        data-testid="application-export-btn"
        class="action-btn icon-left hide-on-mobile"
        :disabled="!hasExportPermissions"
        :aria-disabled="!hasExportPermissions || !!exportFormat"
        :aria-busy="!!exportFormat"
        @click="exportApplications('Excel')"
        :aria-label="excelExportLabel"
        :title="excelExportLabel"
      >
        Exporter la vue complète
        <BetaBadge v-if="isBeta(FeatureId.CATALOGUE_EXCEL_EXPORT)" aria-hidden="true" />
      </DsfrButton>

      <DsfrButton
        v-if="canAccess(FeatureId.CATALOGUE_EXCEL_EXPORT)"
        icon="ri-file-excel-2-line"
        secondary
        data-testid="application-export-btn-mobile"
        class="action-btn icon-left show-on-mobile"
        :disabled="!hasExportPermissions"
        :aria-disabled="!hasExportPermissions || !!exportFormat"
        :aria-busy="!!exportFormat"
        @click="exportApplications('Excel')"
        :aria-label="excelExportLabel"
        :title="excelExportLabel"
      >
        Exporter la vue complète
        <BetaBadge v-if="isBeta(FeatureId.CATALOGUE_EXCEL_EXPORT)" aria-hidden="true" />
      </DsfrButton>

      <DsfrButton
        v-if="canAccess(FeatureId.CATALOGUE_HTML_EXPORT)"
        icon="fr-icon-download-line"
        secondary
        data-testid="applications-export-html-btn"
        class="action-btn icon-left"
        :disabled="!hasExportPermissions"
        :aria-disabled="!hasExportPermissions || !!exportFormat"
        :aria-busy="!!exportFormat"
        @click="exportApplications('HTML')"
        :aria-label="htmlExportLabel"
        :title="htmlExportLabel"
      >
        Exporter en HTML
        <BetaBadge v-if="isBeta(FeatureId.CATALOGUE_HTML_EXPORT)" aria-hidden="true" />
      </DsfrButton>

      <DsfrButton
        v-if="hasGristSyncPermissions"
        icon="ri-refresh-line"
        secondary
        :disabled="!isGristConfigured"
        data-testid="grist-sync-btn"
        class="action-btn icon-left hide-on-mobile"
        aria-haspopup="dialog"
        @click="openGristSync"
        :aria-describedby="!isGristConfigured ? gristSyncHintId : undefined"
      >
        Synchroniser avec Grist
        <BetaBadge v-if="isBeta(FeatureId.GRIST_SYNC)" />
      </DsfrButton>

      <DsfrButton
        v-if="hasGristSyncPermissions"
        icon="ri-refresh-line"
        secondary
        :disabled="!isGristConfigured"
        data-testid="grist-sync-btn-mobile"
        class="action-btn icon-left show-on-mobile"
        aria-haspopup="dialog"
        @click="openGristSync"
        :aria-describedby="!isGristConfigured ? gristSyncHintId : undefined"
      >
        Synchroniser avec Grist
        <BetaBadge v-if="isBeta(FeatureId.GRIST_SYNC)" />
      </DsfrButton>

      <DsfrButton
        label="Créer une campagne qualité"
        icon="ri-mail-send-line"
        secondary
        :disabled="!hasQualityCampaignPermissions"
        data-testid="create-quality-campaign-btn"
        class="action-btn icon-left"
        @click="openCreateCampaign"
        title="Créer une campagne de mise en qualité à partir des filtres actuels"
        aria-label="Créer une campagne qualité à partir des filtres actuels"
      ></DsfrButton>

      <ColumnCustomization data-testid="column-customization" />
      <p v-if="hasGristSyncPermissions && !isGristConfigured" :id="gristSyncHintId" class="fr-hint-text fr-mb-0">
        Pour synchroniser, renseignez votre connexion et vos documents Grist dans l'onglet «
        <RouterLink :to="{ name: routeNames.PROFILE, query: { tab: 'grist' } }">Synchronisation Grist</RouterLink>
        » de votre profil.
      </p>
    </div>
  </div>

  <ReportModal
    :opened="isReportMissingOpen"
    context="global"
    @close="closeReport"
    @status="(s: string) => (reportStatusMessage = s)"
    @busy="(b: boolean) => (reportStatusMessage = b ? 'En cours...' : '')"
  ></ReportModal>

  <CreateQualityCampaignModal :opened="isCreateCampaignOpen" @close="closeCreateCampaign" />

  <GristSyncModal v-if="hasGristSyncPermissions" :opened="isGristSyncOpen" @close="closeGristSync" />
</template>

<style scoped>
.sr-only {
  position: absolute !important;
  height: 1px;
  width: 1px;
  overflow: hidden;
  clip: rect(1px, 1px, 1px, 1px);
  white-space: nowrap;
  border: 0;
  padding: 0;
  margin: -1px;
}

.catalogue-actions {
  position: relative;
}

.other-actions {
  position: absolute;
  top: calc(100% + 0.5rem);
  right: 0;
  z-index: 100;
  display: grid;
  gap: 0.5rem;
  width: min(22rem, 100%);
  padding: 0.75rem;
  background: var(--background-default-grey);
  border: 1px solid var(--border-default-grey);
  box-shadow: var(--raised-shadow);
}

.other-actions > .action-btn,
.other-actions :deep(.column-customization > .fr-btn) {
  width: 100%;
}

.actions {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
}

.action-btn {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: 0.5rem;
  min-height: 44px;
  padding-left: 0.85rem;
  padding-right: 0.85rem;
  white-space: normal;
  text-align: center;
  line-height: 1.2;
}

.action-btn.icon-left ::v-deep(.fr-btn__icon),
.action-btn.icon-left ::v-deep(.fr-icon),
.action-btn.icon-left ::v-deep("[class*='ri-']"),
.action-btn.icon-left ::v-deep("[class*='icon-']") {
  order: -1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 1.05rem;
  line-height: 1;
  height: 1em;
}

.hide-on-mobile {
  display: inline-flex;
}

.action-btn[aria-disabled="true"][aria-busy="true"] {
  color: var(--text-disabled-grey);
  cursor: progress;
}
.show-on-mobile {
  display: none;
}

@media (max-width: 420px) {
  .other-actions {
    position: static;
    margin-top: 0.5rem;
    width: 100%;
  }

  .actions {
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
    gap: 0.45rem;
  }

  .action-btn {
    width: 100%;
    min-height: 48px;
    padding-top: 0.5rem;
    padding-bottom: 0.5rem;
    font-size: 15px;
  }

  .hide-on-mobile {
    display: none !important;
  }
  .show-on-mobile {
    display: inline-flex !important;
  }
}

@media (max-width: 340px) {
  .actions {
    gap: 0.3rem;
  }
  .action-btn {
    padding-left: 0.6rem;
    padding-right: 0.6rem;
  }
}
</style>
