<script setup lang="ts">
import { usePaginatedTable } from "@/composables/use-paginated-table";
import api from "@/api/index";
import type { EmailLogDto } from "@/client/types.gen";
import RefAppTable from "@/components/RefAppTable.vue";
import type { TableColumn } from "@/types/table";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import EmailLogContentModal from "./EmailLogContentModal.vue";

const { data, isLoading, hasLoadedOnce, errorMessage, itemsPerPage, firstIndex, onPage, refresh } = usePaginatedTable<EmailLogDto>(
  15,
  (query) => api.emailControllerFindLogs({ query }),
  "Erreur lors du chargement de l'historique des e-mails.",
);

const statusMessage = computed(() => {
  if (isLoading.value) return "Chargement de l'historique des e-mails…";
  if (!hasLoadedOnce.value || errorMessage.value) return "";
  if (data.value.total === 0) return "Aucun e-mail envoyé pour le moment.";
  return `${data.value.total} e-mail${data.value.total > 1 ? "s" : ""} dans l'historique.`;
});

const columns: TableColumn[] = [
  { field: "sentAt", header: "Date d'envoi", sortable: false },
  { field: "to", header: "Destinataire(s)", sortable: false },
  { field: "subject", header: "Objet", sortable: false },
  { field: "wasSent", header: "Statut", sortable: false },
  { field: "actions", header: "Actions", sortable: false },
];

const tableRows = computed(() =>
  data.value.results.map((log: EmailLogDto) => ({
    id: log.id,
    sentAt: format(new Date(log.sentAt), "dd/MM/yyyy HH:mm", { locale: fr }),
    to: log.to,
    subject: log.subject,
    wasSent: log.wasSent,
    actions: log,
  })),
);

// L'onglet est gardé en vie par le <KeepAlive> d'AdminPage : onMounted ne se déclenche
// qu'une fois. onActivated couvre le montage initial ET chaque retour sur l'onglet, ce qui
// évite d'afficher des données obsolètes (ex: un e-mail envoyé pendant qu'on était sur un autre
// onglet).
onActivated(refresh);
</script>

<template>
  <div>
    <h2 class="fr-h1" data-testid="admin-email-logs-title">Historique des e-mails envoyés</h2>

    <div
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
      :class="errorMessage ? 'fr-alert fr-alert--error fr-mb-2w' : undefined"
      data-testid="admin-email-logs-error"
    >
      <p v-if="errorMessage">{{ errorMessage }}</p>
    </div>

    <output class="fr-sr-only" aria-live="polite" aria-atomic="true" data-testid="admin-email-logs-status">{{ statusMessage }}</output>

    <div v-if="isLoading && !hasLoadedOnce" class="fr-alert fr-alert--info" data-testid="admin-email-logs-loading">
      <p>Chargement de l'historique...</p>
    </div>

    <div v-else-if="hasLoadedOnce">
      <div v-if="data.results.length === 0" class="fr-card fr-p-3w">
        <p class="fr-text--center fr-mb-0">Aucun e-mail envoyé pour le moment.</p>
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
        data-testid="admin-email-logs-table"
        @page="onPage"
      >
        <template #body-wasSent="{ data: row }">
          <DsfrBadge v-if="row.wasSent" label="Envoyé" type="success" small />
          <DsfrBadge v-else label="Non envoyé" type="warning" small />
        </template>

        <template #body-actions="{ data: row }">
          <EmailLogContentModal :log="row.actions" />
        </template>
      </RefAppTable>
    </div>
  </div>
</template>
