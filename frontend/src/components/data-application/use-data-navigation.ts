import { useRouter, type RouteLocationRaw } from "vue-router";
import { routeNames } from "@/router/route-names";
import { useToasterStore } from "@/stores/toasterStore";

export function useDataNavigation() {
  const router = useRouter();
  const toaster = useToasterStore();

  async function navigate(destination: RouteLocationRaw) {
    try {
      await router.push(destination);
    } catch {
      toaster.addErrorMessage("Impossible d'ouvrir la page demandée.");
    }
  }

  return {
    goToDetail: (applicationId: string, dataApplicationId: string) =>
      navigate({ name: routeNames.DATA_APPLICATION_DETAIL, params: { applicationId, dataApplicationId } }),
    goToApplicationData: (id: string) => navigate({ name: routeNames.PROFILEAPP, params: { id, tab: "tab-data" } }),
    goToApplicationProfile: (id: string) => navigate({ name: routeNames.PROFILEAPP, params: { id } }),
    tagSearchLink: (tag: string) => router.resolve({ name: routeNames.SEARCHAPP, query: { tag } }).fullPath,
  };
}
