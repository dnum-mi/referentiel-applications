import { onUnmounted, watch, type Ref } from "vue";
import { useNotificationStore } from "@/stores/notificationStore";
import { useUserStore } from "@/stores/userStore";

export const NOTIFICATIONS_POLLING_INTERVAL_MS = 30_000;

let pollingTimer: ReturnType<typeof setInterval> | undefined;

async function refreshUnreadCount(): Promise<void> {
  try {
    await useNotificationStore().fetchUnreadCount();
  } catch {
    // Le compteur reste inchangé en cas d'indisponibilité réseau ; la tentative suivante corrigera.
  }
}

function startPolling(): void {
  if (pollingTimer) return;
  void refreshUnreadCount();
  pollingTimer = setInterval(() => {
    void refreshUnreadCount();
  }, NOTIFICATIONS_POLLING_INTERVAL_MS);
}

function stopPolling(): void {
  if (!pollingTimer) return;
  clearInterval(pollingTimer);
  pollingTimer = undefined;
}

export function useNotificationPolling(applicationContext: Ref<string>) {
  const userStore = useUserStore();

  watch(
    () => (userStore.hasApplicationAccess ? applicationContext.value : null),
    (context, previous) => {
      if (context === null) stopPolling();
      else if (previous != null) void refreshUnreadCount();
      else startPolling();
    },
    { immediate: true },
  );

  onUnmounted(stopPolling);
}
