<script setup lang="ts">
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import { FeatureId, Permission, type ImportReportDto, type UserControllerSyncOrganizationsFromMaiaData } from "@/client";
import { useBetaFeatures } from "@/composables/use-beta-features";
import BetaBadge from "@/components/BetaBadge.vue";
import { useApplicationStore } from "@/stores/applicationStore";
import { useToasterStore } from "@/stores/toasterStore";
import { useUserStore } from "@/stores/userStore";
import { createImportReportCsv, createImportReportHtml, importStatusLabels } from "@/utils/import-report-export";

const toaster = useToasterStore();
const { canAccess, isBeta, authorize } = useBetaFeatures();
const userStore = useUserStore();
const canExportHtmlReport = computed(
  () => userStore.hasPermissions([Permission.GLOBAL_ADMIN_MANAGE]) && canAccess(FeatureId.IMPORT_REPORT_HTML_EXPORT),
);
const applicationStore = useApplicationStore();
const isLoading = ref(false);
const progressMessage = ref("");

const selectedFile = ref<File | null>(null);
const importReport = ref<ImportReportDto | null>(null);

function onImportFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  selectedFile.value = input.files?.[0] ?? null;
  importReport.value = null;
}

async function recomputeQuality() {
  if (isLoading.value) return;
  isLoading.value = true;
  progressMessage.value = "Calcul des indices de qualité en cours…";
  try {
    await applicationStore.patchApplicationsQuality();
    toaster.addSuccessMessage("Indice de qualité recalculé pour toutes les applications.");
  } catch (error) {
    console.error(error);
  } finally {
    isLoading.value = false;
    progressMessage.value = "";
  }
}

async function runImport() {
  if (isLoading.value || !selectedFile.value) return;
  isLoading.value = true;
  progressMessage.value = "Import du fichier Excel en cours…";
  try {
    const response = await api.importControllerImportExcel({ body: { file: selectedFile.value } });
    if (!isApiSuccess(response) || !response.data) {
      throw new Error("Réponse d'import vide.");
    }
    importReport.value = response.data;
    const { created, updated, errors } = response.data.summary;
    const summary = `${created} créé(s), ${updated} mis à jour, ${errors} en erreur.`;
    if (errors > 0) {
      toaster.addErrorMessage(`Import terminé avec des erreurs : ${summary}`);
    } else {
      toaster.addSuccessMessage(`Import terminé : ${summary}`);
    }
  } catch (error) {
    toaster.addErrorMessage("Erreur lors de l'import du fichier Excel.");
    console.error(error);
  } finally {
    isLoading.value = false;
    progressMessage.value = "";
  }
}

async function downloadImportReport(format: "csv" | "html") {
  if (!importReport.value) return;
  if (format === "html" && !(await authorize(FeatureId.IMPORT_REPORT_HTML_EXPORT, [Permission.GLOBAL_ADMIN_MANAGE]))) return;
  if (!importReport.value) return;
  const content = format === "csv" ? createImportReportCsv(importReport.value) : createImportReportHtml(importReport.value);
  const blob = new Blob([content], { type: `text/${format === "csv" ? "csv" : "html"};charset=utf-8` });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  const date = new Date().toISOString().split("T")[0];
  link.download = `rapport_import_acteurs_${date}.${format}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
}

type MaiaBatchBody = NonNullable<UserControllerSyncOrganizationsFromMaiaData["body"]>;
const DEFAULT_MAIA_BATCH_BODY: MaiaBatchBody = { onlyMissing: true };

async function runMaiaBatch(body: MaiaBatchBody = DEFAULT_MAIA_BATCH_BODY) {
  if (isLoading.value) return;
  isLoading.value = true;
  progressMessage.value = "Synchronisation MAIA des utilisateurs en cours…";
  try {
    const response = await api.userControllerSyncOrganizationsFromMaia({ body });
    if (!isApiSuccess(response)) throw new Error("Lancement du batch MAIA refusé.");
    toaster.addSuccessMessage("Batch MAIA lancé en tâche de fond.");
  } catch (error) {
    toaster.addErrorMessage("Erreur lors du lancement du batch MAIA.");
    console.error(error);
  } finally {
    isLoading.value = false;
    progressMessage.value = "";
  }
}

async function runMaiaActorSync() {
  if (isLoading.value) return;
  isLoading.value = true;
  progressMessage.value = "Synchronisation MAIA des acteurs en cours…";
  try {
    const response = await api.actorControllerSyncFromMaia();
    if (!isApiSuccess(response)) throw new Error("Lancement du batch MAIA des acteurs refusé.");
    toaster.addSuccessMessage("Batch MAIA lancé en tâche de fond.");
  } catch (error) {
    toaster.addErrorMessage("Erreur lors du lancement du batch MAIA.");
    console.error(error);
  } finally {
    isLoading.value = false;
    progressMessage.value = "";
  }
}
</script>

<template>
  <div class="container">
    <output class="fr-sr-only" aria-live="polite" aria-atomic="true" data-testid="admin-batch-progress">{{ progressMessage }}</output>
    <div class="section-card--mt">
      <h2 class="fr-h2">Gestion de l'indice de qualité</h2>
      <DsfrButton
        :label="isLoading ? 'Mise à jour en cours...' : 'Calculer l’indice de qualité de toutes les applications'"
        :icon="{ name: 'ri-refresh-line', animation: isLoading ? 'spin' : undefined }"
        :aria-disabled="isLoading"
        data-testid="admin-quality-recompute-btn"
        title="Lance le calcul de l'indice de qualité pour toutes les applications"
        @click="recomputeQuality()"
      />
    </div>
    <div class="section-card--mt">
      <h2 class="fr-h2">Synchronisation des organisations avec MAIA</h2>
      <div class="maia-sync-organization-container">
        <DsfrButton
          :label="
            isLoading
              ? 'Batch MAIA en cours...'
              : 'Synchroniser les utilisateurs et organisations avec MAIA (utilisateurs sans organisation)'
          "
          :aria-disabled="isLoading"
          :icon="{ name: 'ri-refresh-line', animation: isLoading ? 'spin' : undefined }"
          data-testid="admin-users-maia-batch-btn"
          @click="runMaiaBatch()"
        />
        <DsfrButton
          :label="
            isLoading
              ? 'Batch MAIA en cours...'
              : 'Synchroniser les utilisateurs et organisations avec MAIA (utilisateurs avec organisation)'
          "
          :aria-disabled="isLoading"
          :icon="{ name: 'ri-refresh-line', animation: isLoading ? 'spin' : undefined }"
          data-testid="admin-users-maia-batch-btn"
          @click="runMaiaBatch({ onlyMissing: false })"
        />
      </div>
    </div>
    <div class="section-card--mt">
      <h2 class="fr-h2">Synchronisation des acteurs avec MAIA</h2>
      <div class="maia-sync-actor-container">
        <DsfrButton
          :label="isLoading ? 'Batch MAIA en cours...' : 'Synchroniser les acteurs MAIA'"
          :aria-disabled="isLoading"
          :icon="{ name: 'ri-refresh-line', animation: isLoading ? 'spin' : undefined }"
          data-testid="admin-actor-maia-batch-btn"
          @click="runMaiaActorSync()"
        />
      </div>
    </div>
    <div class="section-card--mt">
      <h2 class="fr-h2">Import Excel (applications, hébergements, acteurs, conformités)</h2>
      <p class="fr-hint-text">
        Importez ou mettez à jour des données en masse à partir d'un fichier Excel au même format que l'export (un onglet par table).
        L'onglet « Applications » est traité en premier, puis les onglets pris en charge (« Hébergements », « Acteurs », « Conformités ») ;
        les autres sont ignorés. Une ligne avec un identifiant met à jour l'enregistrement ; sans identifiant, il est créé.
      </p>
      <div class="import-actor-container">
        <div class="fr-upload-group">
          <label class="fr-label" for="admin-import-file">Fichier Excel (.xlsx)</label>
          <input
            id="admin-import-file"
            class="fr-upload"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            data-testid="admin-import-file"
            @change="onImportFileChange"
          />
        </div>
        <DsfrButton
          :label="isLoading ? 'Import en cours...' : 'Importer le fichier'"
          :disabled="!selectedFile"
          :aria-disabled="isLoading || !selectedFile"
          :icon="{ name: 'ri-upload-2-line', animation: isLoading ? 'spin' : undefined }"
          data-testid="admin-import-submit"
          @click="runImport()"
        />
      </div>

      <div v-if="importReport" class="import-report" data-testid="admin-import-report">
        <p>
          <strong>Rapport d'exécution :</strong>
          <span data-testid="admin-import-report-summary">
            {{ importReport.summary.created }} créé(s), {{ importReport.summary.updated }} mis à jour, {{ importReport.summary.errors }} en
            erreur.
          </span>
        </p>
        <div class="import-report-sheets">
          <div>
            <h3 class="fr-h6">Onglets traités</h3>
            <ul v-if="importReport.summary.processedSheets.length" data-testid="admin-import-processed-sheets">
              <li v-for="(sheet, index) in importReport.summary.processedSheets" :key="index">{{ sheet }}</li>
            </ul>
            <p v-else>Aucun onglet traité.</p>
          </div>
          <div>
            <h3 class="fr-h6">Onglets ignorés</h3>
            <ul v-if="importReport.summary.ignoredSheets.length" data-testid="admin-import-ignored-sheets">
              <li v-for="(sheet, index) in importReport.summary.ignoredSheets" :key="index">{{ sheet }}</li>
            </ul>
            <p v-else>Aucun onglet ignoré.</p>
          </div>
        </div>
        <DsfrTable
          v-if="importReport.entries.length > 0"
          title="Détail par ligne"
          :headers="['Onglet', 'Ligne', 'Statut', 'Identifiant', 'Détail']"
        >
          <tr v-for="(entry, idx) in importReport.entries" :key="idx">
            <td>{{ entry.sheet }}</td>
            <td>{{ entry.row }}</td>
            <td>
              <span
                class="fr-badge fr-badge--sm"
                :class="{
                  'fr-badge--success': entry.status === 'created',
                  'fr-badge--info': entry.status === 'updated',
                  'fr-badge--error': entry.status === 'error',
                }"
              >
                {{ importStatusLabels[entry.status] }}
              </span>
            </td>
            <td>{{ entry.identifier }}</td>
            <td>{{ entry.message }}</td>
          </tr>
        </DsfrTable>
        <section aria-labelledby="admin-import-log-title" class="import-report-logs">
          <h3 id="admin-import-log-title" class="fr-h6">Journal d’exécution</h3>
          <ol v-if="importReport.logs.length" data-testid="admin-import-report-logs">
            <li v-for="(message, index) in importReport.logs" :key="index">
              <p>{{ message }}</p>
            </li>
          </ol>
          <p v-else>Aucun message dans le journal.</p>
        </section>
        <div class="import-report-downloads" role="group" aria-label="Télécharger le rapport complet">
          <DsfrButton
            label="Télécharger le rapport CSV"
            secondary
            icon="ri-download-2-line"
            data-testid="admin-import-report-download"
            @click="downloadImportReport('csv')"
          />
          <DsfrButton
            v-if="canExportHtmlReport"
            secondary
            icon="ri-download-2-line"
            data-testid="admin-import-report-download-html"
            @click="downloadImportReport('html')"
          >
            Télécharger le rapport HTML
            <BetaBadge v-if="isBeta(FeatureId.IMPORT_REPORT_HTML_EXPORT)" />
          </DsfrButton>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.container {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1rem;
}

.maia-sync-organization-container {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1rem;
}

.maia-sync-actor-container {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1rem;
}

.import-actor-container {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1rem;
}

.import-report {
  margin-top: 1rem;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1rem;
}

.import-report-sheets,
.import-report-downloads {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
}

.import-report-logs {
  width: 100%;
  min-width: 0;
}

.import-report-logs p {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.section-card--mt {
  border: 1px solid #ddd;
  border-radius: 4px;
  margin-top: 1rem;
  padding: 1rem;
}
</style>
