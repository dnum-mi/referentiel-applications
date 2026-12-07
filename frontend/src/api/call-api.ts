import { backendErrorMessage } from "@/utils/api-error";
import { isApiSuccess } from "@/api/api-result";
import type { Ref } from "vue";

const pendingCalls = new WeakMap<Ref<boolean>, number>();

/** Le chargement reste actif tant qu'un appel utilisant la même ref est en cours. */
export async function withLoading<T>(isLoading: Ref<boolean>, fn: () => Promise<T>): Promise<T> {
  pendingCalls.set(isLoading, (pendingCalls.get(isLoading) ?? 0) + 1);
  isLoading.value = true;
  try {
    return await fn();
  } finally {
    const remaining = (pendingCalls.get(isLoading) ?? 1) - 1;
    if (remaining > 0) pendingCalls.set(isLoading, remaining);
    else pendingCalls.delete(isLoading);
    isLoading.value = remaining > 0;
  }
}

interface ApiResult<T> {
  data?: T;
  error?: unknown;
  response?: Pick<Response, "ok" | "statusText">;
}

interface CallApiOptions {
  isLoading?: Ref<boolean>;
  errorMessage: string;
  toaster?: { addErrorMessage: (message: string) => void };
}

/** Vérifie les erreurs HTTP du SDK fetch ; les erreurs réseau suivent le même chemin. */
export function callApi<T>(fn: () => Promise<ApiResult<T>>, options: CallApiOptions): Promise<T | undefined> {
  const run = async () => {
    try {
      const result = await fn();
      if (!isApiSuccess(result)) {
        if (result.error instanceof Error) throw result.error;
        throw new Error(backendErrorMessage(result.error, options.errorMessage), { cause: result.error });
      }
      return result.data;
    } catch (error) {
      const message = backendErrorMessage(error, options.errorMessage);
      if (message) options.toaster?.addErrorMessage(message);
      console.error(options.errorMessage, error);
      throw error;
    }
  };

  return options.isLoading ? withLoading(options.isLoading, run) : run();
}
