<script setup lang="ts">
import { backendErrorMessage } from "@/utils/api-error";
import { ApplicationAccessDeniedError, hasFullReadAppPermissions, type ApplicationWithPerms } from "@/models/Application";
import ApplicationOverview from "@/components/ApplicationOverview.vue";
import ApplicationProductExport from "@/components/ApplicationProductExport.vue";
import { computed, onMounted, onBeforeUnmount, ref, watch, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import { setPageTitle } from "@/router";
import { formatDateFR } from "@/composables/use-date";
import { statusApplicationDictionary, typeApplicationDictionary } from "@/constants/dictionary";
import { hasQualityIndex } from "@/utils/quality";
import { useApplicationStore } from "@/stores/applicationStore";
import { useMetadataStore } from "@/stores/metadataStore";
import { useUserStore } from "@/stores/userStore";
import { useToasterStore } from "@/stores/toasterStore";
import { Permission, RelationType, Status } from "@/client";
import type { MetadataDto } from "@/client/types.gen";
import { useAppPermission } from "@/composables/use-app-permission";
import api from "@/api";
import { isApiSuccess } from "@/api/api-result";
import { useSubmissionFocus } from "@/composables/use-submission-focus";

const userStore = useUserStore();
const applicationStore = useApplicationStore();
const metadataStore = useMetadataStore();
const toaster = useToasterStore();
const route = useRoute();
const router = useRouter();
// Les changements d’onglet remplacent l’entrée courante. L’entrée précédente
// garde la liste d’origine, y compris au retour avec Précédent / Suivant.
const previous = router.options.history.state.back;
const cataloguePath = "/recherche-application";
const catalogueLink =
  typeof previous === "string" && (previous === cataloguePath || previous.startsWith(cataloguePath + "?")) ? previous : cataloguePath;
const id = route.params.id as string;
const application = computed<ApplicationWithPerms>(() => applicationStore.applicationsById[id]);
const isLoading = ref(true);
const errorMessage = ref("");
const errorTitle = ref("Chargement impossible");

// Affiché tant que l'utilisateur n'a pas la lecture totale de la fiche (droits limités par son
// périmètre) — fermable pour la session de consultation, comme la version initiale de cette
// alerte qui ne visait que le cas "je viens de créer cette application" (#2212, #2593).
const missingRightsAlertClosed = ref(false);
const hasFullReadRights = computed(() => hasFullReadAppPermissions(application.value?.myPerms));
const showMissingRightsAlert = computed(() => !hasFullReadRights.value && !missingRightsAlertClosed.value);

const isSubscriptionLoading = ref(false);
const isSubscribed = computed(() => userStore.isSubscribed(id));
const subscribeBtn = ref<{ focus: () => void } | null>(null);

async function toggleSubscription() {
  isSubscriptionLoading.value = true;
  try {
    if (isSubscribed.value) {
      await userStore.unsubscribeFromApp(id);
    } else {
      await userStore.subscribeToApp(id);
    }
  } catch (err) {
    console.error("Erreur lors de la modification de l'abonnement", err);
  } finally {
    isSubscriptionLoading.value = false;
    // 12.8 : le bouton reste monté (seul le label change) → conserver le focus dessus après la bascule.
    await nextTick();
    subscribeBtn.value?.focus();
  }
}

const deleteModalOpened = ref(false);
const deleteConfirmationInput = ref("");
const isDeleting = ref(false);
const deletionError = ref("");
useSubmissionFocus(isDeleting);
const applicationLabel = computed(() => (isLoading.value || errorMessage.value ? "" : application.value?.label));

// RGAA-007 : titre de page explicite reprenant le nom de l'application.
watch(
  applicationLabel,
  (label) => {
    if (label) setPageTitle(`Profil d'application : ${label}`);
  },
  { immediate: true },
);

const canReadMetadata = useAppPermission(() => application.value?.myPerms, [Permission.METADATA_READ]);
const canDeleteApplication = useAppPermission(() => application.value?.myPerms, [Permission.DELETE_APPLICATION]);
const canReadRelation = useAppPermission(() => application.value?.myPerms, [Permission.RELATION_READ]);

// Tag "remplacée par" affiché avec les autres tags (statut/IQ/type) : pertinent dès qu'une
// application est à décommissionner ou décommissionnée, si une relation entrante
// "in_replacement_of" existe.
const replacementApplications = ref<{ id: string; label: string }[]>([]);
let replacementRequest = 0;
let disposed = false;
onBeforeUnmount(() => {
  disposed = true;
  replacementRequest++;
});
const DECOMMISSIONING_STATUSES: Status[] = [Status.IN_PRODUCTION_DECOMMISSIONING, Status.DECOMMISSIONED];
const isDecommissioning = computed(
  () => !!application.value?.currentStatus?.status && DECOMMISSIONING_STATUSES.includes(application.value.currentStatus.status),
);

async function loadReplacementApplications() {
  if (disposed) return;
  const request = ++replacementRequest;
  replacementApplications.value = [];
  if (!isDecommissioning.value || !canReadRelation.value) return;
  try {
    // Le badge a sa propre lecture : il ne change pas le contexte de l'onglet Relations.
    const response = await api.relationControllerFindAll({ path: { applicationId: id } });
    if (disposed || request !== replacementRequest) return;
    if (!isApiSuccess(response)) throw new Error("Failed to load replacement relations");
    replacementApplications.value = (response.data ?? [])
      .filter((relation) => relation.applicationTargetId === id && relation.type === RelationType.IN_REPLACEMENT_OF)
      .map((relation) => ({ id: relation.sourceApplication.id, label: relation.sourceApplication.label }));
  } catch (err) {
    if (!disposed && request === replacementRequest) console.error("Failed to load replacement relations:", err);
  }
}

// L'onglet Statuts modifie le statut directement via `applicationStore.fetchApplication`
// sans émettre `update:application` (cf. StatusTab.vue) : sans ce watcher, le tag "remplacée
// par" resterait affiché/masqué avec l'ancien statut après un changement fait depuis cet onglet.
watch(
  () => application.value?.currentStatus?.status,
  () => loadReplacementApplications(),
);

// Les metadatas de fiche ne s'affichent que si le store porte bien CELLES de
// l'application affichée. Le store survit à la navigation : sans ce garde-fou,
// une fiche hors périmètre réafficherait l'auteur et les dates de la
// précédente, faisant passer un utilisateur pour l'auteur d'une application
// qui ne le concerne pas.
const firstMetadata = computed(() => (metadataStore.metadataApplicationId === id ? metadataStore.firstMetadata : null));
const lastMetadata = computed(() => (metadataStore.metadataApplicationId === id ? metadataStore.lastMetadata : null));

async function fetchApplicationMetadata() {
  await applicationStore.fetchApplication(id);
  if (canReadMetadata.value) {
    await metadataStore.getFirstAndLastMetadataByApplication(id);
  } else {
    // Sans METADATA_READ sur CETTE fiche, on ne charge rien : il faut donc
    // purger explicitement le store, sinon la fiche affiche les dates et
    // l'auteur de la dernière application où l'utilisateur avait le droit.
    metadataStore.resetFirstAndLastMetadata();
  }
}

// Regroupe le rafraîchissement des metadatas et du tag "remplacée par" : appelé au
// chargement initial ET à chaque mise à jour de la fiche (ex : changement de statut
// dans l'onglet Statuts), pour que le tag apparaisse/disparaisse sans recharger la page.
async function refreshApplication() {
  await fetchApplicationMetadata();
  await loadReplacementApplications();
}

async function loadApplication(initial = true) {
  if (initial) isLoading.value = true;
  errorMessage.value = "";
  try {
    await refreshApplication();
  } catch (err) {
    if (disposed) return;
    if (err instanceof ApplicationAccessDeniedError) {
      metadataStore.resetFirstAndLastMetadata();
      errorTitle.value = "Accès refusé";
      errorMessage.value = err.message;
      setPageTitle(errorTitle.value);
      return;
    }
    console.error("Failed to load application:", err);
    errorMessage.value = "Impossible de charger les données de l'application.";
  } finally {
    isLoading.value = false;
  }
}

async function copyToClipboard() {
  try {
    if (!navigator.clipboard) {
      toaster.addErrorMessage("Impossible de copier le lien.");
      return;
    }
    await navigator.clipboard.writeText(globalThis.location.href);
    toaster.addSuccessMessage("Lien copié dans le presse-papier !");
  } catch (err) {
    console.error("Failed to copy link to clipboard:", err);
    toaster.addErrorMessage("Impossible de copier le lien.");
  }
}

onMounted(async () => {
  await loadApplication();
  if (route.query.justCreated) {
    await router.replace({ query: { ...route.query, justCreated: undefined } });
  }
});

function resetModal() {
  deleteModalOpened.value = false;
  deleteConfirmationInput.value = "";
  deletionError.value = "";
}

const actions = computed(() => [
  {
    label: "Supprimer définitivement",
    disabled: isDeleting.value || !applicationLabel.value || deleteConfirmationInput.value !== applicationLabel.value,
    "aria-busy": isDeleting.value,
    async onClick() {
      if (isDeleting.value || !applicationLabel.value || deleteConfirmationInput.value !== applicationLabel.value) return;
      deletionError.value = "";
      isDeleting.value = true;
      try {
        await applicationStore.deleteApplication(id);
        resetModal();
      } catch (error) {
        if (deleteModalOpened.value) {
          deletionError.value = backendErrorMessage(error, "Erreur lors de la suppression définitive de l'application.");
        }
      } finally {
        isDeleting.value = false;
      }
    },
  },
  {
    label: "Annuler",
    secondary: true,
    onClick() {
      resetModal();
    },
  },
]);

// Modification faite sous impersonation : afficher aussi l'admin réel (#2226/#2061), comme dans
// les onglets Modifications.
function formatMetadataAuthor(metadata: MetadataDto): string {
  const author = metadata.createdBy?.email ?? "inconnu";
  return metadata.impersonator?.email ? `${author} (via ${metadata.impersonator.email})` : author;
}
</script>

<template>
  <div>
    <AppLoader v-if="isLoading" data-testid="application-loading" label="Chargement de l'application…" />

    <div v-else-if="errorMessage" data-testid="application-error" role="alert" class="fr-alert fr-alert--error fr-m-2w">
      <h1 class="fr-alert__title">{{ errorTitle }}</h1>
      <p>{{ errorMessage }}</p>
      <RouterLink :to="catalogueLink" class="fr-link">Retour à la liste des applications</RouterLink>
    </div>

    <div v-else-if="application" class="application-profile" data-testid="application-profile" aria-labelledby="application-title">
      <RouterLink :to="catalogueLink" class="fr-link fr-icon-arrow-left-line fr-link--icon-left" data-testid="back-to-applications">
        Retour à la liste des applications
      </RouterLink>
      <h1 id="application-title" data-testid="application-title" class="application-title fr-mt-2w">
        {{ application.label }}
      </h1>

      <DsfrAlert
        v-if="showMissingRightsAlert"
        id="application-missing-rights-alert"
        title="Vous n’avez pas accès à l’ensemble des données de cette application"
        description="Vous ne disposez pas des droits en lecture totale sur cette fiche."
        type="warning"
        class="fr-mb-3w"
        closeable
        data-testid="application-missing-rights-alert"
        @close="missingRightsAlertClosed = true"
      ></DsfrAlert>

      <div v-if="firstMetadata || lastMetadata" class="fr-highlight metadata-highlight" data-testid="application-metadata-highlight">
        <div class="metadata-content">
          <p v-if="firstMetadata" class="subtitle" data-testid="application-created-at">
            Date de création de la fiche :
            {{ firstMetadata.createdAt ? formatDateFR(firstMetadata.createdAt) : "inconnue" }}
            ({{ formatMetadataAuthor(firstMetadata) }})
          </p>

          <p v-if="lastMetadata" class="subtitle" data-testid="application-updated-at">
            Dernière modification de la fiche :
            {{ lastMetadata.createdAt ? formatDateFR(lastMetadata.createdAt) : "inconnue" }}
            ({{ formatMetadataAuthor(lastMetadata) }})
          </p>
        </div>
      </div>
      <DsfrButton
        ref="subscribeBtn"
        class="fr-btn--tertiary-no-outline fr-btn--icon-left"
        :class="isSubscribed ? 'fr-icon-notification-3-fill' : 'fr-icon-notification-3-line'"
        :disabled="isSubscriptionLoading"
        :aria-busy="isSubscriptionLoading"
        @click="toggleSubscription"
        :title="
          isSubscribed
            ? 'Abonné(e) - Ne plus recevoir de notifications pour cette application'
            : `S'abonner - Recevoir des notifications lors des modifications`
        "
      >
        {{ isSubscribed ? "Abonné(e)" : "S'abonner" }}
      </DsfrButton>
      <DsfrButton
        class="fr-btn--tertiary-no-outline fr-btn--icon-left fr-icon-links-line"
        data-testid="application-copy-link-btn"
        title="Copier le lien de la fiche application"
        aria-label="Copier le lien de la fiche application"
        @click="copyToClipboard"
      >
        Copier le lien de la fiche application
      </DsfrButton>
      <ApplicationProductExport :application-id="id" />
      <div class="status-tags" aria-hidden="false" data-testid="application-tags">
        <DsfrTag
          v-if="application.currentStatus?.status"
          class="fr-mr-1v"
          :label="
            application.currentStatus.statusDate
              ? `${statusApplicationDictionary[application.currentStatus.status]} depuis le ${formatDateFR(application.currentStatus.statusDate)}`
              : statusApplicationDictionary[application.currentStatus.status]
          "
          data-testid="application-status-tag"
        />

        <DsfrTag
          v-for="replacement in replacementApplications"
          :key="replacement.id"
          class="fr-mr-1v"
          :label="`Remplacée par : ${replacement.label}`"
          :link="`/applications/${replacement.id}`"
          data-testid="application-replaced-by-tag"
        />

        <DsfrTag
          v-if="hasQualityIndex(application)"
          class="fr-mr-1v"
          :label="`IQ: ${application.quality}%`"
          data-testid="application-iq-tag"
        />

        <DsfrTag
          v-if="application.type"
          class="fr-mr-1v"
          :label="`Type: ${typeApplicationDictionary[application.type]}`"
          data-testid="application-type-tag"
        />
      </div>

      <ApplicationOverview :application="application" data-testid="application-overview" @update:application="loadApplication(false)" />

      <DsfrButton
        v-if="canDeleteApplication"
        class="application-delete-btn fr-btn--secondary fr-btn--icon-left fr-icon-delete-line"
        data-testid="application-delete-btn"
        title="Supprimer définitivement cette application"
        @click="deleteModalOpened = true"
      >
        Supprimer l’application
      </DsfrButton>
    </div>

    <DsfrModal
      :opened="deleteModalOpened"
      title="Supprimer définitivement l’application"
      :actions="actions"
      data-testid="application-delete-modal"
      @close="resetModal"
    >
      <div role="alert" aria-live="assertive" aria-atomic="true" data-testid="application-delete-error">
        <p v-if="deletionError" class="fr-error-text">{{ deletionError }}</p>
      </div>
      <DsfrAlert
        id="application-delete-alert"
        title="Cette action est irréversible"
        :description="`Cela concerne l'application ainsi que toutes ses données. Pour confirmer, veuillez retaper le nom de l’application : ${applicationLabel}`"
        type="warning"
        class="fr-mb-3w"
        data-testid="application-delete-alert"
      ></DsfrAlert>

      <DsfrInput
        v-model="deleteConfirmationInput"
        type="text"
        placeholder="Nom de l’application"
        data-testid="application-delete-input"
        title="Entrez le nom de l’application pour confirmer"
        aria-label="Entrer le nom de l’application pour confirmer"
        description-id="application-delete-alert"
      ></DsfrInput>
    </DsfrModal>
  </div>
</template>

<style scoped>
.application-profile {
  position: relative;
  margin: 2rem 1rem;
  padding-bottom: 1rem;
}

.subtitle {
  font-weight: 600;
  font-size: 1rem;
  color: var(--text-mention-grey);
  margin: 0.25rem 0;
}

.status-tags {
  margin: 1rem;
}

.application-delete-btn {
  margin-top: 1rem;
}

@media (min-width: 769px) {
  .application-delete-btn {
    position: absolute;
    top: 0.5rem;
    right: 0.5rem;
    margin-top: 0;
  }
}

@media (max-width: 768px) {
  .application-delete-btn {
    width: 100%;
  }

  .metadata-highlight {
    margin-bottom: 1rem;
  }
}

.metadata-highlight .metadata-content {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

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
</style>
