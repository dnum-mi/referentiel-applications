<script setup lang="ts">
import { usePaginatedTable } from "@/composables/use-paginated-table";
import { focusTarget } from "@/utils/focus-target";
import api from "@/api/index";
import type { ActionLogControllerFindAllData, ActionLogDto } from "@/client/types.gen";
import RefAppTable from "@/components/RefAppTable.vue";
import { PERMISSIONS_LABELS, RolesWording } from "@/utils/roles-utils";
import type { TableColumn } from "@/types/table";
import { DsfrSearchBar } from "@gouvminint/vue-dsfr";
import { format } from "date-fns";
import { fr } from "date-fns/locale";

type ActionLogMethodFilter = NonNullable<NonNullable<ActionLogControllerFindAllData["query"]>["method"]>;

const methodOptions: { value: ActionLogMethodFilter | ""; text: string }[] = [
  { value: "", text: "Toutes les méthodes" },
  { value: "POST", text: "POST" },
  { value: "PATCH", text: "PATCH" },
  { value: "PUT", text: "PUT" },
  { value: "DELETE", text: "DELETE" },
];

const search = ref("");
const method = ref<ActionLogMethodFilter | "">("");
const userEmail = ref("");
const impersonatorEmail = ref("");
const createdAtGte = ref("");
const createdAtLte = ref("");
const impersonatedOnly = ref(false);
const isResetting = ref(false);

const { data, isLoading, hasLoadedOnce, errorMessage, itemsPerPage, firstIndex, onPage, refresh, resetPage, cancelPending } =
  usePaginatedTable<ActionLogDto>(
    20,
    (query) =>
      api.actionLogControllerFindAll({
        query: {
          ...query,
          search: search.value || undefined,
          method: method.value || undefined,
          userEmail: userEmail.value || undefined,
          impersonatorEmail: impersonatorEmail.value || undefined,
          impersonatedOnly: impersonatedOnly.value || undefined,
          createdAtGte: convertLocalToUTC(createdAtGte.value),
          createdAtLte: convertLocalToUTC(createdAtLte.value),
        },
      }),
    "Erreur lors du chargement du journal des actions.",
  );

const statusMessage = computed(() => {
  if (isLoading.value) return "Chargement du journal des actions…";
  if (!hasLoadedOnce.value || errorMessage.value) return "";
  if (data.value.total === 0) return "Aucune action journalisée.";
  return `${data.value.total} action${data.value.total > 1 ? "s" : ""} journalisée${data.value.total > 1 ? "s" : ""}.`;
});

const hasActiveFilters = computed(() =>
  Boolean(
    search.value ||
      method.value ||
      userEmail.value ||
      impersonatorEmail.value ||
      createdAtGte.value ||
      createdAtLte.value ||
      impersonatedOnly.value,
  ),
);

const selectedLog = ref<ActionLogDto | null>(null);
const detailTriggerEl = ref<HTMLElement | null>(null);
const detailModalOrigin = {
  focus: () => detailTriggerEl.value?.focus(),
};

const columns: TableColumn[] = [
  { field: "date", header: "Date", sortable: false },
  { field: "method", header: "Méthode", sortable: false },
  { field: "path", header: "Chemin", sortable: false },
  { field: "statusCode", header: "Statut", sortable: false },
  { field: "user", header: "Identité effective", sortable: false },
  { field: "actions", header: "Actions", sortable: false },
];

function convertLocalToUTC(localDateTimeString: string): string | undefined {
  const timestamp = Date.parse(localDateTimeString);
  return Number.isNaN(timestamp) ? undefined : new Date(timestamp).toISOString();
}

function formatActionDateTime(value: string | Date): string {
  return format(new Date(value), "dd/MM/yyyy HH:mm:ss", { locale: fr });
}

function toIsoTimestamp(value: string | Date): string {
  return new Date(value).toISOString();
}

// Action créée sous impersonation : afficher aussi l'admin réel (#2061, #2228), comme
// pour les Modifications et les Signalements.
function formatAccess(log: ActionLogDto): string | null {
  if (!log.accessRole) return null;
  const grant = log.accessPermission ? PERMISSIONS_LABELS[log.accessPermission] : RolesWording[log.accessRole];
  const scope = log.accessScope ?? (log.statusCode < 400 ? "Périmètre global" : "Sans périmètre défini");
  return `${grant} · ${scope}`;
}

function formatUser(log: ActionLogDto): string {
  return log.impersonator?.email ? `${log.user.email} (via ${log.impersonator.email})` : log.user.email;
}

const tableRows = computed(() =>
  data.value.results.map((log: ActionLogDto) => ({
    id: log.id,
    date: formatActionDateTime(log.createdAt),
    isoDate: toIsoTimestamp(log.createdAt),
    method: log.method,
    path: log.path,
    access: formatAccess(log),
    statusCode: log.statusCode,
    user: formatUser(log),
    userEmail: log.user.email,
    impersonatorEmail: log.impersonator?.email ?? null,
    raw: log,
  })),
);

function openDetail(log: ActionLogDto, event: Event) {
  detailTriggerEl.value = focusTarget(event.currentTarget);
  // WebKit ne focalise pas les boutons au clic. La modale doit mémoriser le bon élément avant son ouverture.
  detailModalOrigin.focus();
  selectedLog.value = log;
}

function closeDetail() {
  selectedLog.value = null;
}

let textFilterTimer: ReturnType<typeof setTimeout> | undefined;

function submitSearch() {
  clearTimeout(textFilterTimer);
  return resetPage();
}

async function resetFilters() {
  isResetting.value = true;
  search.value = "";
  method.value = "";
  userEmail.value = "";
  impersonatorEmail.value = "";
  createdAtGte.value = "";
  createdAtLte.value = "";
  impersonatedOnly.value = false;
  await nextTick();
  isResetting.value = false;
  return submitSearch();
}

watch([search, userEmail, impersonatorEmail], () => {
  if (isResetting.value) return;
  clearTimeout(textFilterTimer);
  textFilterTimer = setTimeout(submitSearch, 300);
});

watch([method, createdAtGte, createdAtLte, impersonatedOnly], () => {
  if (!isResetting.value) return submitSearch();
});

function cancelPendingWork() {
  clearTimeout(textFilterTimer);
  cancelPending();
}

onDeactivated(cancelPendingWork);
onBeforeUnmount(cancelPendingWork);

// L'onglet est gardé en vie par le <KeepAlive> d'AdminPage : onMounted ne se déclenche
// qu'une fois. onActivated couvre le montage initial ET chaque retour sur l'onglet.
onActivated(refresh);
</script>

<template>
  <div>
    <h2 class="fr-h1" data-testid="admin-action-logs-title">Journal des actions</h2>
    <p>Ce journal répertorie les créations, modifications et suppressions ainsi que les consultations et exports du menu Technologies.</p>

    <div class="fr-grid-row fr-grid-row--gutters fr-mb-2w">
      <div class="fr-col-12 fr-col-md-8">
        <DsfrSearchBar
          v-model.trim="search"
          label="Rechercher"
          placeholder="Recherche par chemin ou par email"
          button-text="Rechercher"
          data-testid="admin-action-logs-search"
          @search="submitSearch"
        />
      </div>
      <div class="fr-col-12 fr-col-md-4">
        <DsfrSelect v-model="method" :options="methodOptions" label="Méthode HTTP" data-testid="admin-action-logs-method" />
      </div>
      <div class="fr-col-12 fr-col-md-6">
        <DsfrInputGroup
          v-model.trim="userEmail"
          label="Identité effective"
          label-visible
          placeholder="Email de l'utilisateur effectif"
          data-testid="admin-action-logs-user-email"
        />
      </div>
      <div class="fr-col-12 fr-col-md-6">
        <DsfrInputGroup
          v-model.trim="impersonatorEmail"
          label="Administrateur réel"
          label-visible
          placeholder="Email de l'administrateur réel"
          data-testid="admin-action-logs-impersonator-email"
        />
      </div>
      <div class="fr-col-12 fr-col-md-4">
        <DsfrInputGroup
          v-model="createdAtGte"
          label="Date de début"
          label-visible
          type="datetime-local"
          data-testid="admin-action-logs-date-from"
        />
      </div>
      <div class="fr-col-12 fr-col-md-4">
        <DsfrInputGroup
          v-model="createdAtLte"
          label="Date de fin"
          label-visible
          type="datetime-local"
          data-testid="admin-action-logs-date-to"
        />
      </div>
      <div class="fr-col-12 fr-col-md-4 action-logs-filter-actions">
        <div data-testid="admin-action-logs-impersonated-only">
          <DsfrCheckbox
            id="admin-action-logs-impersonated-only-input"
            v-model="impersonatedOnly"
            name="impersonatedOnly"
            :value="true"
            label="Sous impersonation uniquement"
          />
        </div>
        <DsfrButton
          type="button"
          label="Réinitialiser les filtres"
          secondary
          size="sm"
          :disabled="!hasActiveFilters"
          data-testid="admin-action-logs-reset"
          @click="resetFilters"
        />
      </div>
    </div>

    <div
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
      :class="errorMessage ? 'fr-alert fr-alert--error fr-mb-2w' : undefined"
      data-testid="admin-action-logs-error"
    >
      <p v-if="errorMessage">{{ errorMessage }}</p>
    </div>

    <output class="fr-sr-only" aria-live="polite" aria-atomic="true" data-testid="admin-action-logs-status">{{ statusMessage }}</output>

    <div v-if="isLoading && !hasLoadedOnce" class="fr-alert fr-alert--info" data-testid="admin-action-logs-loading">
      <p>Chargement du journal...</p>
    </div>

    <div v-else-if="hasLoadedOnce">
      <div v-if="data.results.length === 0" class="fr-card fr-p-3w">
        <p class="fr-text--center fr-mb-0">Aucune action journalisée.</p>
      </div>

      <RefAppTable
        v-else
        :items="tableRows"
        :columns="columns"
        data-key="id"
        :loading="isLoading"
        :lazy="true"
        :paginator="true"
        :rows="itemsPerPage"
        :first="firstIndex"
        :total-records="data.total"
        data-testid="admin-action-logs-table"
        @page="onPage"
      >
        <template #body-date="{ data: row }">
          <time :datetime="row.isoDate">{{ row.date }}</time>
        </template>

        <template #body-path="{ data: row }">
          {{ row.path }}
          <p v-if="row.access" class="fr-text--sm fr-mb-0">{{ row.access }}</p>
        </template>

        <template #body-user="{ data: row }">
          <div>
            <span :data-testid="`action-log-row-${row.id}-user`">{{ row.userEmail }}</span>
            <template v-if="row.impersonatorEmail">
              <br />
              <span class="fr-text--sm fr-text-mention--grey" :data-testid="`action-log-row-${row.id}-impersonator`">
                Administrateur réel (via {{ row.impersonatorEmail }})
              </span>
            </template>
          </div>
        </template>

        <template #body-actions="{ data: row }">
          <DsfrButton
            label="Voir"
            size="sm"
            secondary
            data-testid="admin-action-log-detail-btn"
            :title="`Voir le détail de l'action ${row.method} ${row.path}`"
            :aria-label="`Voir le détail de l'action ${row.method} ${row.path}`"
            @click="openDetail(row.raw, $event)"
          />
        </template>
      </RefAppTable>
    </div>

    <Teleport to="body">
      <DsfrModal
        :opened="selectedLog !== null"
        :origin="detailModalOrigin"
        size="md"
        title="Détail de l'action journalisée"
        data-testid="admin-action-log-detail-modal"
        @close="closeDetail"
      >
        <dl v-if="selectedLog" class="action-log-detail-meta fr-mb-0">
          <dt>Identifiant</dt>
          <dd data-testid="action-log-detail-id">
            <code>{{ selectedLog.id }}</code>
          </dd>

          <dt>Horodatage</dt>
          <dd data-testid="action-log-detail-date">
            <time :datetime="toIsoTimestamp(selectedLog.createdAt)">{{ formatActionDateTime(selectedLog.createdAt) }}</time>
          </dd>

          <dt>Méthode HTTP</dt>
          <dd data-testid="action-log-detail-method">{{ selectedLog.method }}</dd>

          <dt>Chemin</dt>
          <dd data-testid="action-log-detail-path">
            <code>{{ selectedLog.path }}</code>
          </dd>

          <dt>Statut HTTP</dt>
          <dd data-testid="action-log-detail-status">{{ selectedLog.statusCode }}</dd>

          <dt>Identité effective</dt>
          <dd data-testid="action-log-detail-user">{{ selectedLog.user.email }}</dd>

          <template v-if="selectedLog.impersonator?.email">
            <dt>Administrateur réel</dt>
            <dd data-testid="action-log-detail-impersonator">{{ selectedLog.impersonator.email }}</dd>
          </template>
        </dl>
      </DsfrModal>
    </Teleport>
  </div>
</template>

<style scoped>
.action-logs-filter-actions {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: flex-start;
  gap: 0.75rem;
}

.action-log-detail-meta {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.5rem 1.25rem;
}

.action-log-detail-meta dt {
  font-weight: 700;
}

.action-log-detail-meta dd {
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
