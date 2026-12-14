import { computed, ref, shallowRef } from "vue";
import { isApiSuccess } from "@/api/api-result";

interface Cursor {
  page: number;
  rows: number;
}

interface Page<T> {
  results: T[];
  total: number;
}

interface PageResponse<T> {
  data?: Page<T>;
  response?: Pick<Response, "ok">;
  error?: unknown;
}

export function usePaginatedTable<T>(
  size: number,
  request: (query: { page: number; pageSize: number }) => Promise<PageResponse<T>>,
  failureMessage: string,
) {
  const data = shallowRef<Page<T>>({ results: [], total: 0 });
  const isLoading = ref(false);
  const hasLoadedOnce = ref(false);
  const errorMessage = ref("");
  const cursor = shallowRef({ page: 0, rows: size });
  let committed = cursor.value;
  let generation = 0;

  async function onPage({ page, rows }: Cursor): Promise<void> {
    // Le curseur suit la demande en cours. Seule la dernière réponse peut valider cette page ou la restaurer.
    const current = ++generation;
    cursor.value = { page, rows };
    isLoading.value = true;
    errorMessage.value = "";
    try {
      const result = await request({ page, pageSize: rows });
      if (current !== generation) return;
      if (!isApiSuccess(result) || !result.data) throw new Error(failureMessage);
      // Après suppression, la page courante peut ne plus exister.
      const last = Math.max(0, Math.ceil(result.data.total / rows) - 1);
      if (page > last) return onPage({ page: last, rows });
      data.value = result.data;
      committed = cursor.value;
      hasLoadedOnce.value = true;
    } catch {
      if (current === generation) {
        cursor.value = committed;
        errorMessage.value = failureMessage;
      }
    } finally {
      if (current === generation) isLoading.value = false;
    }
  }

  return {
    data,
    isLoading,
    hasLoadedOnce,
    errorMessage,
    firstIndex: computed(() => cursor.value.page * cursor.value.rows),
    itemsPerPage: computed(() => cursor.value.rows),
    onPage,
    cancelPending() {
      generation++;
      isLoading.value = false;
    },
    refresh: () => onPage(cursor.value),
    resetPage: () => onPage({ page: 0, rows: cursor.value.rows }),
  };
}
