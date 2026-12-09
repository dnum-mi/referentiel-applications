import { useMaiaRequest } from "@/composables/use-maia-request";
import { isApiSuccess } from "@/api/api-result";
import { ref, shallowRef } from "vue";
import api from "@/api";
import { withLoading } from "@/api/call-api";
import type { ApplicationDto, CreateActorDto, OrganizationDto } from "@/client/types.gen";
import { useApplicationStore } from "@/stores/applicationStore";
import { useOrganizationStore } from "@/stores/organizationStore";
import { useToasterStore } from "@/stores/toasterStore";
import { backendErrorMessage } from "@/utils/api-error";
import type { ApplicationFormData, ApplicationFormMode, ContactRole } from "./application-form.types";

export function useApplicationFormActions(
  getData: () => ApplicationFormData,
  getMode: () => ApplicationFormMode,
  getId: () => string | undefined,
  isFormVisible: () => boolean = () => false,
) {
  const toaster = useToasterStore();
  const applicationStore = useApplicationStore();
  const organizationStore = useOrganizationStore();
  const isSubmitting = ref(false);
  const saveError = ref("");
  const createdApplication = shallowRef<ApplicationDto>();
  const savedContacts = ref(new Set<ContactRole>());
  const moaRequest = useMaiaRequest([() => getData().moa, () => getData().moa.email, getId]);
  const moeRequest = useMaiaRequest([() => getData().moe, () => getData().moe.email, getId]);
  const moaSyncing = moaRequest.isSyncing;
  const moeSyncing = moeRequest.isSyncing;
  const initialMoaOrganization = ref<OrganizationDto | null>(null);
  const initialMoeOrganization = ref<OrganizationDto | null>(null);

  function reportSaveError(message: string) {
    saveError.value = message;
    if (!isFormVisible()) toaster.addErrorMessage(message);
  }

  async function createActor(applicationId: string, contact: CreateActorDto) {
    const response = await api.applicationActorsControllerCreate({
      path: { applicationId },
      body: {
        actorTypeId: contact.actorTypeId,
        isGroup: contact.isGroup,
        organizationId: contact.organizationId || undefined,
        email: contact.email || undefined,
        firstname: contact.isGroup ? undefined : contact.firstname || undefined,
        lastname: contact.isGroup ? undefined : contact.lastname || undefined,
        applicationId,
      },
    });
    if (!isApiSuccess(response)) throw response.error;
  }

  async function save(): Promise<ApplicationDto | undefined> {
    if (isSubmitting.value || moaSyncing.value || moeSyncing.value) return;
    saveError.value = "";
    return withLoading(isSubmitting, async () => {
      const data = getData();
      const { application } = data;
      const body = {
        ...application,
        purposes: application.purposes.filter((value) => value.trim()),
        targetPopulations: application.targetPopulations.filter((value) => value.trim()),
      };
      try {
        if (getMode() === "edit") {
          const id = getId();
          if (!id) return;
          const updated = await applicationStore.patchApplication({ ...body, id });
          applicationStore.applicationsById[id] = updated;
          toaster.addSuccessMessage("Application mise à jour avec succès !");
          return updated;
        }

        if (!createdApplication.value) {
          const response = await api.applicationControllerCreate({ body });
          if (!isApiSuccess(response) || !response.data) throw response.error;
          createdApplication.value = response.data;
        }

        for (const role of ["moa", "moe"] as const) {
          if (savedContacts.value.has(role)) continue;
          try {
            await createActor(createdApplication.value.id, data[role]);
            savedContacts.value.add(role);
          } catch {
            reportSaveError(
              `La fiche a été créée. L’ajout du contact ${role.toUpperCase()} a échoué. Vous pouvez réessayer ou ouvrir la fiche créée.`,
            );
            return;
          }
        }
        toaster.addSuccessMessage("Application créée avec succès !");
        return createdApplication.value;
      } catch (error) {
        reportSaveError(backendErrorMessage(error, "Une erreur est survenue"));
      }
    });
  }

  async function syncContact(role: ContactRole) {
    const contact = getData()[role];
    const isSyncing = role === "moa" ? moaSyncing : moeSyncing;
    const initialOrganization = role === "moa" ? initialMoaOrganization : initialMoeOrganization;
    const email = contact.email?.trim();
    if (isSyncing.value) return;
    if (!email) {
      toaster.addErrorMessage("L'email est requis pour synchroniser depuis MAIA");
      return;
    }
    const request = (role === "moa" ? moaRequest : moeRequest).begin();
    if (!request) return;
    try {
      const response = await api.userControllerSyncOrganizationFromMaiaByEmail({ path: { email } });
      if (!request.isCurrent()) return;
      if (!isApiSuccess(response) || !response.data) {
        const status = (response as { response?: { status?: number } }).response?.status;
        const fallback =
          typeof status === "number" && status >= 500
            ? "Le service MAIA est momentanément indisponible."
            : "Erreur lors de la synchronisation MAIA (email non trouvé)";
        toaster.addErrorMessage(backendErrorMessage(response.error, fallback));
        return;
      }
      const { organizationId, firstName, lastName } = response.data;
      const organization = organizationId ? await organizationStore.getById(organizationId) : null;
      if (!request.isCurrent()) return;
      if (firstName) contact.firstname = firstName;
      if (lastName) contact.lastname = lastName;
      if (organizationId) {
        initialOrganization.value = organization ?? null;
        contact.organizationId = organizationId;
        toaster.addSuccessMessage(`Organisation ${role.toUpperCase()} synchronisée depuis MAIA`);
      } else if (!firstName && !lastName) {
        toaster.addErrorMessage("Aucune personne trouvée dans MAIA pour cet email.");
      }
    } catch {
      if (request.isCurrent()) toaster.addErrorMessage("Erreur lors de la synchronisation MAIA");
    } finally {
      request.finish();
    }
  }

  function cancelMaia() {
    moaRequest.invalidate();
    moeRequest.invalidate();
  }

  return {
    cancelMaia,
    save,
    isSubmitting,
    saveError,
    createdApplication,
    savedContacts,
    syncContact,
    moaSyncing,
    moeSyncing,
    initialMoaOrganization,
    initialMoeOrganization,
  };
}
