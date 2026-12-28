import { type Permission, Roles } from "@/client/types.gen";
import { computed } from "vue";
import { useUserStore } from "@/stores/userStore";

const compareCodes = (left: string, right: string) => left.localeCompare(right, "en");

/** Invalide les résultats liés au profil, sans reproduire les droits calculés par fiche côté API. */
export function useSearchAccessContext(includePermission: (permission: Permission) => boolean = () => true) {
  const userStore = useUserStore();
  return computed(() => {
    const user = userStore.user;
    return JSON.stringify([
      userStore.hasApplicationAccess,
      user?.id,
      user?.email?.toLowerCase(),
      user?.role,
      user?.type,
      user?.organizationId,
      user?.organization?.path,
      user?.scopeOrganizationId,
      user?.scopeOrganization?.path,
      [...new Set(user?.permissions ?? [])].filter(includePermission).sort(compareCodes),
      [...new Set(user?.additionalPermissions ?? [])].filter(includePermission).sort(compareCodes),
    ]);
  });
}

/** Périmètre indiqué dans les vues d’applications pour l’administrateur restreint. */
export function useApplicationScope() {
  const userStore = useUserStore();
  return computed(() => {
    const user = userStore.user;
    if (user?.role !== Roles.ADMIN || !user.scopeOrganizationId) return null;
    return user.scopeOrganization?.path || "Périmètre restreint";
  });
}
