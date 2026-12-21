import { ref } from "vue";
import { isApiSuccess } from "@/api/api-result";
import { useSubmissionFocus } from "@/composables/use-submission-focus";
import { useToasterStore } from "@/stores/toasterStore";

interface MutationResponse {
  response?: Pick<Response, "ok" | "status">;
  error?: unknown;
}

interface RecordActions {
  id: () => string | undefined;
  remove: (id: string) => Promise<MutationResponse>;
  closeEditor: () => void;
  refresh: () => void;
  messages: {
    created: string;
    updated: string;
    deleted: string;
    deleteFailed: string;
    saveFailed: string;
    byStatus?: Record<number, string>;
  };
  describeError?: (error: unknown, fallback: string) => string;
}

/** Partage le cycle des formulaires d’administration en conservant leur validation et leurs messages métier. */
export function useRecordActions(options: RecordActions) {
  const toaster = useToasterStore();
  const isSaving = ref(false);
  const isDeleting = ref(false);
  const isDeleteModalOpen = ref(false);
  const errorMessage = ref("");
  useSubmissionFocus(isSaving);
  useSubmissionFocus(isDeleting);
  const { messages } = options;

  async function save(request: (id: string | undefined) => Promise<MutationResponse>) {
    if (isSaving.value) return;
    isSaving.value = true;
    errorMessage.value = "";
    const id = options.id();
    try {
      const result = await request(id);
      if (!isApiSuccess(result)) {
        const message = messages.byStatus?.[result.response?.status ?? 0] ?? messages.saveFailed;
        errorMessage.value = options.describeError?.(result.error, message) ?? message;
        return false;
      }
    } catch {
      errorMessage.value = messages.saveFailed;
      return false;
    } finally {
      isSaving.value = false;
    }
    toaster.addSuccessMessage(id ? messages.updated : messages.created);
    options.closeEditor();
    options.refresh();
    return true;
  }

  function openDeleteModal() {
    isDeleteModalOpen.value = true;
  }
  function closeDeleteModal() {
    isDeleteModalOpen.value = false;
  }
  async function deleteRecord() {
    const id = options.id();
    if (!id || isDeleting.value) return;
    isDeleting.value = true;
    try {
      const result = await options.remove(id);
      if (!isApiSuccess(result)) throw new Error(messages.deleteFailed);
    } catch {
      toaster.addErrorMessage(messages.deleteFailed);
      return;
    } finally {
      isDeleting.value = false;
    }
    toaster.addSuccessMessage(messages.deleted);
    closeDeleteModal();
    options.refresh();
  }
  return { isSaving, isDeleting, isDeleteModalOpen, errorMessage, save, openDeleteModal, closeDeleteModal, deleteRecord };
}
