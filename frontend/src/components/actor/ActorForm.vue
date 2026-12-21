<script setup lang="ts">
import { useMaiaRequest } from "@/composables/use-maia-request";
import { isApiSuccess } from "@/api/api-result";
import api from "@/api/index.js";
import type { ActorTypeDto, CreateActorDto, MaiaOrganizationSuggestionDto, OrganizationDto } from "@/client/types.gen.js";
import type { Application } from "@/models/Application";
import { useOrganizationStore } from "@/stores/organizationStore";
import { useToasterStore } from "@/stores/toasterStore";
import { backendErrorMessage } from "@/utils/api-error";
import type { PropType } from "vue";
import { computed, ref, watch } from "vue";
import OrganizationSearchSelect from "../common/OrganizationSearchSelect.vue";
import { useSubmissionFocus } from "@/composables/use-submission-focus";

const props = defineProps({
  initialData: Object as PropType<CreateActorDto>,
  isSubmitting: Boolean,
  opened: { type: Boolean, default: true },
  errorMessage: { type: String, default: "" },
  application: {
    type: Object as PropType<Application>,
    required: true,
  },
  actorTypes: {
    type: Array as PropType<ActorTypeDto[]>,
    required: true,
  },
});

const emit = defineEmits(["submit", "cancel"]);
useSubmissionFocus(() => props.isSubmitting);

const organizationStore = useOrganizationStore();
const toaster = useToasterStore();
const initialOrganization = ref<OrganizationDto | null>(null);

function applyMaiaSuggestion(contact: CreateActorDto, suggestion: MaiaOrganizationSuggestionDto, organization?: OrganizationDto) {
  const { firstName, lastName, organizationId } = suggestion;
  if (firstName) contact.firstname = firstName;
  if (lastName) contact.lastname = lastName;
  if (organizationId) {
    initialOrganization.value = organization ?? null;
    contact.organizationId = organizationId;
    toaster.addSuccessMessage("Organisation synchronisée depuis MAIA");
  } else if (!firstName && !lastName) {
    toaster.addErrorMessage("Aucune personne trouvée dans MAIA pour cet email.");
  }
}

async function syncFromMaiaByEmail() {
  if (!props.opened) return;
  const email = form.value.email?.trim();
  if (!email) {
    toaster.addErrorMessage("L'email est requis pour synchroniser depuis MAIA");
    return;
  }
  const request = maiaRequest.begin();
  if (!request) return;
  const contact = form.value;
  try {
    const response = await api.userControllerSyncOrganizationFromMaiaByEmail({ path: { email } });
    if (!request.isCurrent()) return;
    if (!isApiSuccess(response) || !response.data) {
      const status = response.response?.status;
      const fallback =
        typeof status === "number" && status >= 500
          ? "Le service MAIA est momentanément indisponible."
          : "Erreur lors de la synchronisation MAIA (email non trouvé)";
      toaster.addErrorMessage(backendErrorMessage(response.error, fallback));
      return;
    }

    const { organizationId } = response.data;
    const organization = organizationId ? await organizationStore.getById(organizationId) : undefined;
    if (!request.isCurrent()) return;
    applyMaiaSuggestion(contact, response.data, organization);
  } catch (error) {
    if (!request.isCurrent()) return;
    console.error("Erreur lors de la synchronisation MAIA:", error);
    toaster.addErrorMessage("Erreur lors de la synchronisation MAIA");
  } finally {
    request.finish();
  }
}

const form = ref<CreateActorDto>({
  actorTypeId: "",
  isGroup: false,
  applicationId: props.application.id,
});

const maiaRequest = useMaiaRequest([() => form.value, () => form.value.email, () => props.opened, () => props.application.id]);
const isSyncingFromMaia = maiaRequest.isSyncing;

// `computed` (et non une valeur figée) : la modale reste montée entre deux ouvertures (DsfrModal
// ne fait que masquer son contenu), il faut donc réagir si `actorTypes` change pendant ce temps
// (ex. création d'un nouveau type d'acteur depuis la matrice des permissions).
// Le type d'acteur système (isDefault) n'a pas à être filtré ici : l'API `GET /actorTypes`
// l'exclut déjà par défaut (non assignable à un acteur réel).
const actorTypeOptions = computed(() =>
  [...props.actorTypes]
    .sort((a, b) => a.label.localeCompare(b.label, "fr"))
    .map((type) => ({
      text: type.label,
      value: type.id,
    })),
);

// Handle organization ID with proper typing
const organizationId = computed({
  get: () => form.value.organizationId || "",
  set: (value: string) => {
    form.value.organizationId = value === "" ? null : value;
  },
});

// La modale reste montée entre deux ouvertures (cf. commentaire sur `actorTypeOptions`) : on
// resynchronise le formulaire et l'organisation initiale à chaque changement d'acteur édité
// (ou passage édition -> création), plutôt qu'une seule fois au montage.
watch(
  () => [props.initialData, props.opened] as const,
  async ([initialData, opened], _, onCleanup) => {
    let current = true;
    onCleanup(() => {
      current = false;
    });
    if (!opened) return;
    form.value = {
      actorTypeId: "",
      isGroup: false,
      ...initialData,
      applicationId: props.application.id,
    };
    initialOrganization.value = null;
    if (initialData?.organizationId) {
      try {
        const org = await organizationStore.getById(initialData.organizationId);
        if (current && org) {
          initialOrganization.value = org;
        }
      } catch (error) {
        console.error("Error loading initial organization:", error);
      }
    }
  },
  { immediate: true, flush: "sync" },
);

const isFormValid = computed(() => {
  return form.value.actorTypeId && form.value.actorTypeId !== "" && organizationId.value && organizationId.value !== "";
});

const isGroup = computed(() => !!form.value.isGroup);

function handleSubmit() {
  if (props.isSubmitting || isSyncingFromMaia.value || !isFormValid.value) return;
  const formData = {
    ...form.value,
    email: form.value.email?.trim() || "",
    firstname: isGroup.value ? null : (form.value.firstname?.trim() ?? undefined),
    lastname: isGroup.value ? null : (form.value.lastname?.trim() ?? undefined),
  };

  if (
    props.initialData &&
    !window.confirm(
      `Confirmer la modification des coordonnées de cet acteur ?\n\nNom : ${[formData.firstname, formData.lastname].filter(Boolean).join(" ") || "Non renseigné"}\nEmail : ${formData.email || "Non renseigné"}\n\nLes coordonnées et le rattachement affichés seront enregistrés.`,
    )
  ) {
    return;
  }

  emit("submit", formData);
}
</script>

<template>
  <form data-testid="actor-form" @submit.prevent="handleSubmit">
    <p class="fr-text--sm fr-mb-3w" data-testid="required-fields-hint">* = champs obligatoires</p>
    <div role="alert" aria-live="assertive" aria-atomic="true" data-testid="actor-form-error">
      <p v-if="errorMessage" class="fr-error-text">{{ errorMessage }}</p>
    </div>
    <fieldset :disabled="isSyncingFromMaia" class="maia-fields" aria-label="Coordonnées de l’acteur">
      <DsfrSelect
        v-model="form.actorTypeId"
        label="Type d'acteur"
        required
        :options="actorTypeOptions"
        data-testid="actor-type-select"
        class="fr-mb-3w"
      />

      <DsfrInput
        v-model="form.email"
        label="Email"
        label-visible
        type="email"
        placeholder="exemple@domaine.com"
        data-testid="actor-email-input"
        class="fr-mb-3w"
      />
      <DsfrButton
        type="button"
        label="Synchroniser depuis MAIA (par email)"
        :icon="isSyncingFromMaia ? { name: 'ri-refresh-line', animation: 'spin' } : undefined"
        :aria-busy="isSyncingFromMaia"
        size="sm"
        tertiary
        :disabled="isSyncingFromMaia || !form.email?.trim()"
        data-testid="admin-user-sync-maia-btn"
        title="Synchroniser depuis MAIA (par email)"
        aria-label="Synchroniser depuis MAIA (par email)"
        @click="syncFromMaiaByEmail"
        style="margin-bottom: 1rem"
      />

      <OrganizationSearchSelect
        v-model="organizationId"
        :initial-organization="initialOrganization"
        data-testid="actor-organization"
        class="fr-mb-3w"
        required
      />

      <DsfrCheckbox
        v-model="form.isGroup"
        name="isGroup"
        :value="true"
        label="Cet acteur est rattaché(e) à une entité"
        data-testid="actor-is-group-checkbox"
        class="fr-mb-3w"
      />

      <template v-if="!isGroup">
        <fieldset class="fr-fieldset fr-mb-3w" aria-labelledby="actor-identity-legend">
          <legend id="actor-identity-legend" class="fr-fieldset__legend">Identité de l'acteur</legend>
          <div class="fr-fieldset__element">
            <DsfrInput v-model="form.firstname" label="Prénom" label-visible placeholder="Prénom" data-testid="actor-firstname-input" />
          </div>
          <div class="fr-fieldset__element">
            <DsfrInput v-model="form.lastname" label="Nom" label-visible placeholder="Nom de famille" data-testid="actor-lastname-input" />
          </div>
        </fieldset>
      </template>
    </fieldset>
    <div class="fr-btns-group fr-btns-group--right fr-mt-4w">
      <DsfrButton type="button" secondary label="Annuler" data-testid="actor-cancel-btn" @click="$emit('cancel')" />
      <DsfrButton
        type="submit"
        :disabled="isSubmitting || isSyncingFromMaia || !isFormValid"
        :aria-busy="isSubmitting"
        :label="isSubmitting ? 'Enregistrement...' : 'Enregistrer'"
        data-testid="actor-submit-btn"
      >
        <template v-if="isSubmitting">
          <span class="fr-loading fr-loading--sm" data-testid="actor-submit-loading">
            <span class="fr-loading__icon" aria-hidden="true" />
          </span>
        </template>
      </DsfrButton>
    </div>
  </form>
</template>

<style scoped>
.maia-fields {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
</style>
