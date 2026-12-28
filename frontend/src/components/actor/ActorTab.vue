<script setup lang="ts">
import { isApiSuccess } from "@/api/api-result";
import api from "@/api/index";
import { type ActorDto, type CreateActorDto, Permission } from "@/client/types.gen";
import OrgaLink from "@/components/organization/OgaLink.vue";
import useModal from "@/composables/use-modal";
import type { APP_PERMISSIONS, Application } from "@/models/Application";
import { useActorTypeStore } from "@/stores/actorTypeStore";
import { useOrganizationStore } from "@/stores/organizationStore";
import { useToasterStore } from "@/stores/toasterStore";
import type { TableColumn } from "@/types/table";
import type { DsfrButtonProps } from "@gouvminint/vue-dsfr";
import type { DataTablePageEvent } from "primevue/datatable";
import { computed, nextTick, onBeforeMount, ref, watch } from "vue";
import RefAppTable from "../RefAppTable.vue";
import ActorForm from "./ActorForm.vue";
import { useAppPermission } from "@/composables/use-app-permission";

defineOptions({ inheritAttrs: false });

const props = defineProps<{
  application: Application & { myPerms: Set<APP_PERMISSIONS> };
  isMobile?: boolean;
}>();

const emit = defineEmits<{ "update:application": [] }>();
const actorTypeStore = useActorTypeStore();
const orgStore = useOrganizationStore();
const toaster = useToasterStore();
const actorModal = useModal<ActorDto>();
const actors = ref<ActorDto[]>([]);

const selectedActorIds = ref<string[]>([]);
const currentPage = ref(0);
const showDeleteConfirmation = ref(false);
const deleteError = ref("");
const isDeleting = ref(false);
const loading = ref(false);
const formError = ref("");
watch([actorModal.isModalOpen, actorModal.isCreateModalOpen], () => (formError.value = ""));
const canEdit = useAppPermission(() => props.application.myPerms, [Permission.ACTOR_WRITE]);

const columns: TableColumn[] = [
  { field: "Sélection", header: "Sélection", sortable: false },
  { field: "Organisation", header: "Organisation", sortable: true },
  { field: "Groupe", header: "Rattaché(e)", sortable: true },
  { field: "Type", header: "Type", sortable: true },
  { field: "Email", header: "Email", sortable: true },
  { field: "Prénom", header: "Prénom", sortable: true },
  { field: "Nom", header: "Nom", sortable: true },
  { field: "Actions", header: "Actions", sortable: false },
];

const pageSize = ref(5);
const firstIndex = computed(() => currentPage.value * pageSize.value);

const actorTypesList = computed(() => actorTypeStore.actorTypes);
function getActorTypeLabel(typeId: string): string {
  const type = actorTypesList.value.find((t) => t.id === typeId);
  return type?.label || "Type inconnu";
}

const tableRows = computed(() =>
  actors.value.map((actor) => {
    const org = actor.organizationId ? orgStore.organizations[actor.organizationId] : undefined;
    const name = [actor.firstname, actor.lastname].filter(Boolean).join(" ").trim();
    const identity = name && actor.email ? `${name} (${actor.email})` : name || actor.email || `Acteur ${actor.id}`;
    return {
      id: actor.id,
      Sélection: actor.id,
      Identité: identity,
      organisationId: actor.organizationId ?? undefined,
      Organisation: org?.sigle || org?.path || "",
      Type: getActorTypeLabel(actor.actorTypeId),
      Email: actor.email || "",
      Prénom: actor.firstname || "",
      Nom: actor.lastname || "",
      Actions: {
        edit: () => actorModal.openModal(actor),
      },
      Groupe: actor.isGroup ? "Oui" : "Non",
    };
  }),
);

async function fetchActorsByApplication(applicationId: string) {
  const response = await api.applicationActorsControllerFindAll({
    path: { applicationId },
    query: { pageSize: 0 },
  });
  actors.value = response.data?.results ?? [];
}

async function updateActor({ id: _id, ...actor }: CreateActorDto & { id?: string }, applicationId: string, actorId: string) {
  const response = await api.applicationActorsControllerUpdated({
    path: { applicationId, id: actorId },
    body: actor,
  });
  if (!isApiSuccess(response)) {
    throw new Error(`Failed to update actor for application ${applicationId}`);
  }
  return response.data;
}

async function deleteActor(actorId: string, applicationId: string) {
  const response = await api.applicationActorsControllerDelete({
    path: { applicationId, id: actorId },
  });
  if (!isApiSuccess(response)) throw new Error("Actor deletion failed");
}

onBeforeMount(async () => {
  loading.value = true;
  try {
    await actorTypeStore.fetchAll();
    await fetchActorsByApplication(props.application.id);
    const ids = new Set(actors.value.map((actor) => actor.organizationId));
    await Promise.all([...ids].flatMap((id) => (id && !orgStore.organizations[id] ? [orgStore.fetchById(id)] : [])));
  } finally {
    loading.value = false;
  }
});

// RGAA-059 (7.5 / 12.8) : message de statut restitué aux TA + focus rendu au bouton déclencheur.
const statusMessage = ref("");
const lastTrigger = ref<HTMLElement | null>(null);
const actorActions = ref<HTMLDivElement | null>(null);
const actorTable = ref<HTMLDivElement | null>(null);
function rememberTrigger(event?: Event) {
  lastTrigger.value = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
}

function prepareCardAction(event?: Event) {
  event?.stopPropagation?.();
  rememberTrigger(event);
}

async function restoreActorFocus(actorId?: string) {
  await nextTick();
  const selectedRow = Array.from(actorTable.value?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [])
    .find((input) => input.value === actorId)
    ?.closest("tr");
  const trigger =
    lastTrigger.value?.isConnected && !lastTrigger.value.matches(":disabled")
      ? lastTrigger.value
      : selectedRow?.querySelector<HTMLElement>('[data-testid="actor-edit-btn"]') ||
        actorActions.value?.querySelector<HTMLElement>('[data-testid="actor-add-btn"]');
  trigger?.focus();
}

async function closeActorModal() {
  const actorId = actorModal.selectedItem.value?.id;
  actorModal.closeModal();
  // Une tentative de sauvegarde remonte la liste et peut remplacer le déclencheur.
  await restoreActorFocus(actorId);
}

async function handleSaveActors(actor: CreateActorDto & { id?: string }) {
  formError.value = "";
  loading.value = true;
  let saved = false;

  try {
    if (actor.id) {
      await updateActor(actor, props.application.id, actor.id);
    } else {
      const response = await api.applicationActorsControllerCreate({
        path: { applicationId: props.application.id },
        body: actor,
      });
      if (!isApiSuccess(response)) throw new Error("Actor creation failed");
    }
    actorModal.closeModal();
    saved = true;
    emit("update:application");
    await fetchActorsByApplication(props.application.id);
    statusMessage.value = "Acteur sauvegardé avec succès !";
    toaster.addSuccessMessage("Acteur sauvegardé avec succès !");
  } catch {
    formError.value = "Erreur lors de la sauvegarde de l’acteur. Votre saisie est conservée.";
  } finally {
    loading.value = false;
  }
  if (saved) {
    await restoreActorFocus(actor.id);
  }
}

function removeSelectedActors(event: Event) {
  if (selectedActorIds.value.length === 0) {
    toaster.addErrorMessage("Aucune sélection.");
    return;
  }
  rememberTrigger(event);
  deleteError.value = "";
  showDeleteConfirmation.value = true;
}

async function confirmDelete() {
  if (!canEdit.value || isDeleting.value) return;
  const actorsToDelete = actors.value.filter((actor) => selectedActorIds.value.includes(actor.id));

  if (actorsToDelete.length === 0) {
    showDeleteConfirmation.value = false;
    return;
  }

  isDeleting.value = true;
  deleteError.value = "";
  try {
    const results = await Promise.allSettled(actorsToDelete.map((actor) => deleteActor(actor.id, props.application.id)));
    const failedIds = actorsToDelete.filter((_, index) => results[index].status === "rejected").map((actor) => actor.id);
    if (failedIds.length < actorsToDelete.length) {
      // Un seul recalcul pour le lot, même si certaines suppressions ont échoué.
      emit("update:application");
      await fetchActorsByApplication(props.application.id);
    }
    if (failedIds.length) {
      selectedActorIds.value = failedIds;
      throw new Error("Actor deletion failed");
    }
    selectedActorIds.value = [];
    showDeleteConfirmation.value = false;
    statusMessage.value = "Acteurs supprimés avec succès !";
    toaster.addSuccessMessage("Acteurs supprimés avec succès !");
    await restoreActorFocus();
  } catch {
    deleteError.value = "Erreur lors de la suppression d'un ou plusieurs acteurs. La sélection restante est conservée pour réessayer.";
    if (!showDeleteConfirmation.value) toaster.addErrorMessage(deleteError.value);
  } finally {
    isDeleting.value = false;
  }
}

function cancelDelete() {
  showDeleteConfirmation.value = false;
}

function onPage(event: DataTablePageEvent) {
  currentPage.value = event.page;
  pageSize.value = event.rows;
}

function getCardButtons(actor: ActorDto): DsfrButtonProps[] {
  return [
    {
      label: "Modifier",
      icon: "fr-icon-edit-line",
      tertiary: true,
      size: "sm",
      disabled: !canEdit.value,
      onClick: (event?: Event) => {
        prepareCardAction(event);
        actorModal.openModal(actor);
      },
    },
    {
      label: "Supprimer",
      icon: "fr-icon-delete-line",
      tertiary: true,
      size: "sm",
      disabled: !canEdit.value,
      onClick: (event?: Event) => {
        prepareCardAction(event);
        selectedActorIds.value = [actor.id];
        deleteError.value = "";
        showDeleteConfirmation.value = true;
      },
    },
  ];
}
</script>

<template>
  <p class="fr-sr-only" aria-live="polite" aria-atomic="true" data-testid="actor-status">{{ statusMessage }}</p>
  <div ref="actorActions" class="actor-actions fr-grid-row fr-grid-row--middle fr-mb-3w" v-bind="$attrs" data-testid="actor-tab">
    <div class="fr-col-12 fr-col-lg">
      <h3 class="fr-mb-0">Gestion des acteurs</h3>
    </div>
    <div v-if="!props.isMobile && !loading && canEdit && selectedActorIds.length > 0" class="fr-col-auto">
      <DsfrButton
        type="button"
        tertiary
        icon="fr-icon-delete-line"
        data-testid="actor-bulk-delete-btn"
        title="Supprimer tous les acteurs sélectionnés"
        @click="removeSelectedActors"
      >
        Supprimer la sélection
      </DsfrButton>
    </div>
    <div class="fr-col-auto">
      <DsfrButton
        type="button"
        title="Ajouter un nouvel acteur à l’application"
        aria-label="Ajouter un acteur"
        class="fr-btn--icon-left fr-icon-add-line"
        :disabled="!canEdit"
        data-testid="actor-add-btn"
        @click="
          (e) => {
            rememberTrigger(e);
            actorModal.openCreateModal();
          }
        "
      >
        Ajouter un acteur
      </DsfrButton>
    </div>
  </div>

  <div v-if="!loading && actors.length === 0" class="text-center" data-testid="actor-empty-state">
    <p>Aucun acteur enregistré.</p>
  </div>

  <div v-else ref="actorTable" data-testid="actor-table">
    <AppLoader v-if="loading" data-testid="actor-loader"></AppLoader>

    <template v-if="!loading && !props.isMobile">
      <RefAppTable
        :items="tableRows"
        :columns="columns"
        :paginator="true"
        :rows="pageSize"
        :first="firstIndex"
        :total-records="actors.length"
        data-test-id="actor-table"
        empty-message="Aucun acteur enregistré."
        @page="onPage"
      >
        <template #body-Sélection="{ data }">
          <input
            v-model="selectedActorIds"
            type="checkbox"
            :value="data.Sélection"
            :aria-label="`Sélectionner ${data.Identité} — ${data.Type}`"
            :data-testid="`actor-row-select-${data.Sélection}`"
          />
        </template>

        <template #body-Organisation="{ data }">
          <OrgaLink v-if="data.organisationId" :organization-id="data.organisationId"></OrgaLink>
          <template v-else> Aucune organisation </template>
        </template>

        <template #body-Email="{ data }">
          <a
            v-if="data.Email"
            :href="`mailto:${data.Email}`"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="actor-email-link"
            :title="`Envoyer un email à ${data.Email} - nouvelle fenêtre`"
          >
            <span class="fr-sr-only">Envoyer un email à </span>{{ data.Email }}<span class="fr-sr-only"> - nouvelle fenêtre</span>
          </a>
        </template>

        <template #header-Groupe>
          <DsfrTooltip
            aria-label="Afficher l’aide sur le rattachement des acteurs"
            content="Établir le lien entre une personne physique et une boîte e-mail fonctionnelle (ex. : équipe, service)"
            @keydown.enter.stop
            @keydown.space.stop
          />
        </template>

        <template #body-Actions="{ data }">
          <DsfrButton
            :title="`Modifier ${data.Identité}`"
            :aria-label="`Modifier ${data.Identité}`"
            tertiary
            size="sm"
            icon="fr-icon-edit-line"
            :disabled="!canEdit"
            data-testid="actor-edit-btn"
            @click="
              (e) => {
                rememberTrigger(e);
                data.Actions.edit();
              }
            "
          >
            Modifier
          </DsfrButton>
        </template>

        <template #body-Type="{ data }">
          <DsfrTag :label="String(data.Type)" small class="actor-type-tag" :data-testid="`actor-type-tag-${data.Type}`"></DsfrTag>
        </template>
      </RefAppTable>
    </template>

    <div v-if="props.isMobile" class="actor-card-list">
      <DsfrCard
        v-for="actor in actors"
        :key="actor.id"
        :title="`${actor.firstname || ''} ${actor.lastname || ''}`.trim() || '—'"
        :description="actor.email || ''"
        :buttons="getCardButtons(actor)"
        size="sm"
        :no-arrow="true"
        class="fr-mb-2w"
        :data-testid="`actor-card-${actor.id}`"
      >
        <template #start-details>
          <DsfrTag
            :label="getActorTypeLabel(actor.actorTypeId)"
            small
            class="fr-mr-2w"
            :data-testid="`actor-type-tag-${actor.id}`"
          ></DsfrTag>
        </template>

        <template #end-details>
          <div class="fr-text--sm">
            <strong class="fr-mr-1w">Organisation :</strong>
            <OrgaLink v-if="actor.organizationId" :organization-id="actor.organizationId"></OrgaLink>
            <span v-else>Aucune organisation</span>
            <div v-if="actor.email" class="fr-mt-1v">
              <a
                :href="`mailto:${actor.email}`"
                data-testid="actor-email-link"
                :title="`Envoyer un email à ${actor.email}`"
                :aria-label="`Envoyer un email à ${actor.email}`"
              >
                {{ actor.email }}
              </a>
            </div>
          </div>
        </template>
      </DsfrCard>
    </div>
  </div>

  <DsfrModal
    :opened="actorModal.isModalOpen.value || actorModal.isCreateModalOpen.value"
    :title="actorModal.isCreateModalOpen.value ? 'Ajouter un acteur' : 'Modifier l\'acteur'"
    data-testid="actor-modal"
    @close="closeActorModal"
  >
    <ActorForm
      :opened="actorModal.isModalOpen.value || actorModal.isCreateModalOpen.value"
      v-bind="{ application, initialData: actorModal.selectedItem.value ?? undefined }"
      :is-submitting="loading"
      :error-message="formError"
      :actor-types="actorTypesList"
      data-testid="actor-form-container"
      @submit="handleSaveActors"
      @cancel="closeActorModal"
    ></ActorForm>
  </DsfrModal>

  <DeleteConfirmationModal
    :opened="showDeleteConfirmation"
    :error-message="deleteError"
    :is-submitting="isDeleting"
    item-name="les acteurs sélectionnés"
    data-testid="actor-delete-modal"
    @confirm="confirmDelete"
    @cancel="cancelDelete"
  ></DeleteConfirmationModal>
</template>

<style scoped>
.actor-actions {
  gap: 1rem;
}

input[type="checkbox"] {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 2px solid var(--dsfr-border, #ccc);
  position: relative;
  transition:
    background-color 0.3s ease,
    border-color 0.3s ease;
}

.truncate {
  display: inline-block;
  max-width: 230px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.actor-card-list {
  display: flex;
  flex-direction: column;
}
.actor-type-tag {
  display: inline-block;
}
</style>
