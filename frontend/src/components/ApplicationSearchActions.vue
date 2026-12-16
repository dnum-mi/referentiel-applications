<script setup lang="ts">
import { ref, useId, watch } from "vue";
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

function closeOtherActions() {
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
const canExportExcel = computed(() => hasExportPermissions.value && canAccess(FeatureId.CATALOGUE_EXCEL_EXPORT));
const canExportHtml = computed(() => hasExportPermissions.value && canAccess(FeatureId.CATALOGUE_HTML_EXPORT));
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
const excelViewText = "Exporter la vue filtrée";
const excelViewLabel = computed(() => {
  const count = ` (${total.value} application${total.value === 1 ? "" : "s"})`;
  return `${excelViewText}${count}${isBeta(FeatureId.CATALOGUE_EXCEL_EXPORT) ? " — fonctionnalité bêta" : ""}`;
});

const canSyncGrist = computed(
  () =>
    canAccess(FeatureId.GRIST_SYNC) &&
    !!userStore.user?.gristUrl &&
    !!userStore.user.hasGristApiKey &&
    !!userStore.user.gristDocIds?.length,
);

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

const hasOtherActions = computed(
  () => canExportExcel.value || canExportHtml.value || canSyncGrist.value || hasQualityCampaignPermissions.value,
);
watch(hasOtherActions, (available) => {
  if (!available) otherActionsOpen.value = false;
});
</script>

<template>
  <div data-testid="application-search-actions">
    <output aria-live="polite" class="sr-only">{{ reportStatusMessage }}</output>
    <output class="fr-sr-only" aria-live="polite" aria-atomic="true">{{
      exportFormatLabel ? `Préparation de l’export ${exportFormatLabel}…` : ""
    }}</output>

    <div class="actions">
      <DsfrButton
        v-if="hasCreateApplicationsPermissions"
        icon="fr-icon-add-line"
        type="button"
        data-testid="create-application-btn"
        class="action-btn icon-left"
        @click="router.push({ name: routeNames.CREATEAPP })"
        label="Ajouter une application"
      />

      <DsfrButton
        v-if="hasCreateGlobalReport"
        secondary
        icon="fr-icon-alert-line"
        aria-haspopup="dialog"
        :aria-controls="isReportMissingOpen ? 'fr-modal-1' : undefined"
        type="button"
        data-testid="report-missing-app"
        class="action-btn icon-left report-btn"
        @click="openReport"
        title="Signalement général (pour signaler une application manquante de façon globale)"
        aria-label="Faire un signalement pour une application manquante (signalement général)"
        :aria-expanded="isReportMissingOpen ? 'true' : 'false'"
      >
        Faire un signalement
      </DsfrButton>

      <div
        v-if="hasOtherActions"
        ref="actionsRoot"
        class="actions-dropdown"
        @keydown.esc="closeOtherActions"
        @focusout="dismissOtherActions"
      >
        <DsfrButton
          ref="otherActionsButton"
          :id="`${otherActionsId}-button`"
          type="button"
          tertiary
          class="action-btn"
          data-testid="catalogue-other-actions"
          label="Autres actions"
          :icon="otherActionsOpen ? 'fr-icon-arrow-up-s-line' : 'fr-icon-arrow-down-s-line'"
          icon-right
          :aria-expanded="otherActionsOpen"
          :aria-controls="otherActionsId"
          @click="otherActionsOpen = !otherActionsOpen"
        />

        <div
          v-show="otherActionsOpen"
          :id="otherActionsId"
          role="group"
          :aria-labelledby="`${otherActionsId}-button`"
          class="other-actions"
        >
          <DsfrButton
            v-if="canExportExcel && canExportExcelView"
            v-show="!exportFormat || exportFormat === 'ExcelView'"
            icon="ri-file-excel-2-line"
            tertiary
            no-outline
            data-testid="application-export-view-btn"
            class="action-btn icon-left"
            :aria-disabled="!!exportFormat"
            :aria-busy="exportFormat === 'ExcelView'"
            @click="exportApplications('ExcelView')"
            :aria-label="excelViewLabel"
            title="Exporter les colonnes affichées pour toutes les applications correspondant aux filtres actuels"
          >
            {{ excelViewText }}
            <BetaBadge v-if="isBeta(FeatureId.CATALOGUE_EXCEL_EXPORT)" aria-hidden="true" />
          </DsfrButton>

          <DsfrButton
            v-if="canExportExcel"
            v-show="!exportFormat || exportFormat === 'Excel'"
            icon="ri-file-excel-2-line"
            tertiary
            no-outline
            data-testid="application-export-btn"
            class="action-btn icon-left hide-on-mobile"
            :aria-disabled="!!exportFormat"
            :aria-busy="!!exportFormat"
            @click="exportApplications('Excel')"
            :aria-label="excelExportLabel"
            :title="excelExportLabel"
          >
            Exporter la vue complète
            <BetaBadge v-if="isBeta(FeatureId.CATALOGUE_EXCEL_EXPORT)" aria-hidden="true" />
          </DsfrButton>

          <DsfrButton
            v-if="canExportExcel"
            v-show="!exportFormat || exportFormat === 'Excel'"
            icon="ri-file-excel-2-line"
            tertiary
            no-outline
            data-testid="application-export-btn-mobile"
            class="action-btn icon-left show-on-mobile"
            :aria-disabled="!!exportFormat"
            :aria-busy="!!exportFormat"
            @click="exportApplications('Excel')"
            :aria-label="excelExportLabel"
            :title="excelExportLabel"
          >
            Exporter la vue complète
            <BetaBadge v-if="isBeta(FeatureId.CATALOGUE_EXCEL_EXPORT)" aria-hidden="true" />
          </DsfrButton>

          <DsfrButton
            v-if="canExportHtml"
            v-show="!exportFormat || exportFormat === 'HTML'"
            icon="ri-download-line"
            tertiary
            no-outline
            data-testid="applications-export-html-btn"
            class="action-btn icon-left"
            :aria-disabled="!!exportFormat"
            :aria-busy="!!exportFormat"
            @click="exportApplications('HTML')"
            :aria-label="htmlExportLabel"
            :title="htmlExportLabel"
          >
            Exporter en HTML
            <BetaBadge v-if="isBeta(FeatureId.CATALOGUE_HTML_EXPORT)" aria-hidden="true" />
          </DsfrButton>

          <DsfrButton
            v-if="canSyncGrist"
            icon="ri-refresh-line"
            tertiary
            no-outline
            data-testid="grist-sync-btn"
            class="action-btn icon-left hide-on-mobile"
            aria-haspopup="dialog"
            @click="openGristSync"
          >
            Synchroniser avec Grist
            <BetaBadge v-if="isBeta(FeatureId.GRIST_SYNC)" />
          </DsfrButton>

          <DsfrButton
            v-if="canSyncGrist"
            icon="ri-refresh-line"
            tertiary
            no-outline
            data-testid="grist-sync-btn-mobile"
            class="action-btn icon-left show-on-mobile"
            aria-haspopup="dialog"
            @click="openGristSync"
          >
            Synchroniser avec Grist
            <BetaBadge v-if="isBeta(FeatureId.GRIST_SYNC)" />
          </DsfrButton>

          <DsfrButton
            v-if="hasQualityCampaignPermissions"
            label="Créer une campagne qualité"
            icon="ri-mail-send-line"
            tertiary
            no-outline
            data-testid="create-quality-campaign-btn"
            aria-haspopup="dialog"
            class="action-btn icon-left"
            @click="openCreateCampaign"
            title="Créer une campagne de mise en qualité à partir des filtres actuels"
            aria-label="Créer une campagne qualité à partir des filtres actuels"
          ></DsfrButton>
        </div>
      </div>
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

  <GristSyncModal v-if="canSyncGrist" :opened="isGristSyncOpen" @close="closeGristSync" />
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

.actions-dropdown {
  position: relative;
}

.actions-dropdown > .fr-btn[aria-expanded="true"] {
  background-color: var(--background-open-blue-france);
  --hover: var(--background-open-blue-france-hover);
  --active: var(--background-open-blue-france-active);
}

.other-actions {
  position: absolute;
  top: 100%;
  right: 0;
  z-index: 100;
  display: grid;
  width: min(20rem, 100vw - 2rem);
  background: var(--background-overlap-grey);
  border-top: 1px solid var(--border-open-blue-france);
  box-shadow: var(--overlap-shadow);
}

.other-actions > .action-btn {
  width: 100%;
  justify-content: flex-start;
  text-align: left;
}

.other-actions > .action-btn + .action-btn {
  border-top: 1px solid var(--border-default-grey);
}

.actions {
  display: flex;
  gap: 0.75rem 0.5rem;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
}

:deep(.action-btn) {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: 0.5rem;
  min-height: 44px;
  padding-inline: 0.75rem;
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

@media (min-width: 421px) {
  :deep(.action-btn) {
    font-size: 0.875rem;
  }

  .actions .fr-btn--icon-left,
  .actions .fr-btn--icon-right {
    gap: 0;
  }
}

@media (max-width: 420px) {
  .other-actions {
    width: 100%;
  }

  .actions {
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
    gap: 0.45rem;
  }

  :deep(.action-btn) {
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
    display: inline-flex;
  }
}

@media (max-width: 340px) {
  .actions {
    gap: 0.3rem;
  }
  :deep(.action-btn) {
    padding-inline: 0.6rem;
  }
}
</style>
