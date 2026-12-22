import { isApiSuccess } from "@/api/api-result";
import type { EmailLogDto, NotificationDto, NotificationType } from "@/client/types.gen";
import { defineStore } from "pinia";
import { ref } from "vue";
import api from "@/api/index";
import { useToasterStore } from "@/stores/toasterStore";

export const useNotificationStore = defineStore("notificationStore", () => {
  const notifications = ref<NotificationDto[]>([]);
  const bellNotifications = ref<NotificationDto[]>([]);
  let requestId = 0;
  const total = ref(0);
  const unreadCount = ref(0);
  const isLoading = ref(false);
  const emailPreview = ref<EmailLogDto | null>(null);

  let accessGeneration = 0;

  function resetNotifications() {
    accessGeneration++;
    requestId++;
    notifications.value = [];
    bellNotifications.value = [];
    total.value = 0;
    unreadCount.value = 0;
    isLoading.value = false;
    closeEmailPreview();
  }

  async function fetchNotifications(page = 0, pageSize = 15, order: "asc" | "desc" = "desc", type?: NotificationType) {
    const currentRequest = ++requestId;
    isLoading.value = true;
    try {
      const response = await api.notificationControllerFindAll({
        query: { page, pageSize, sortBy: "createdAt", order, type },
      });
      if (currentRequest !== requestId) return false;
      if (!isApiSuccess(response) || !response.data) throw new Error("Réponse de notifications invalide");
      notifications.value = response.data.results;
      total.value = response.data.total;
      return true;
    } catch {
      if (currentRequest === requestId) {
        useToasterStore().addErrorMessage("Les notifications n’ont pas pu être chargées. Veuillez réessayer.");
      }
      return false;
    } finally {
      if (currentRequest === requestId) isLoading.value = false;
    }
  }

  async function fetchBellNotifications() {
    const generation = accessGeneration;
    const response = await api.notificationControllerFindAll({ query: { page: 0, pageSize: 10, sortBy: "createdAt", order: "desc" } });
    if (generation !== accessGeneration) return;
    if (response.data) bellNotifications.value = response.data.results;
  }

  async function fetchUnreadCount() {
    const generation = accessGeneration;
    const response = await api.notificationControllerCountUnread();
    if (generation !== accessGeneration) return;
    if (response.data) {
      unreadCount.value = response.data.count;
    }
  }

  async function markAsRead(id: string) {
    const generation = accessGeneration;
    const toaster = useToasterStore();
    const notification = notifications.value.find((n) => n.id === id) ?? bellNotifications.value.find((n) => n.id === id);
    if (notification?.isRead) {
      return;
    }
    try {
      const response = await api.notificationControllerMarkAsRead({ path: { id } });
      if (generation !== accessGeneration) return;
      if (!isApiSuccess(response)) {
        throw new Error("Erreur lors du marquage de la notification comme lue");
      }
      for (const item of [...notifications.value, ...bellNotifications.value]) {
        if (item.id === id) item.isRead = true;
      }
      unreadCount.value = Math.max(0, unreadCount.value - 1);
    } catch {
      toaster.addErrorMessage("Erreur lors du marquage de la notification comme lue.");
    }
  }

  async function markAllAsRead() {
    const generation = accessGeneration;
    const toaster = useToasterStore();
    try {
      const response = await api.notificationControllerMarkAllAsRead();
      if (generation !== accessGeneration) return false;
      if (!isApiSuccess(response)) {
        throw new Error("Erreur lors du marquage des notifications comme lues");
      }
      notifications.value = notifications.value.map((n) => ({ ...n, isRead: true }));
      bellNotifications.value = bellNotifications.value.map((n) => ({ ...n, isRead: true }));
      unreadCount.value = 0;
      return true;
    } catch {
      toaster.addErrorMessage("Erreur lors du marquage des notifications comme lues.");
      return false;
    }
  }

  async function deleteNotification(id: string) {
    const generation = accessGeneration;
    const toaster = useToasterStore();
    try {
      const response = await api.notificationControllerDelete({ path: { id } });
      if (generation !== accessGeneration) return false;
      if (!isApiSuccess(response)) {
        throw new Error("Erreur lors de la suppression de la notification");
      }
      const removed = notifications.value.find((n) => n.id === id);
      notifications.value = notifications.value.filter((n) => n.id !== id);
      bellNotifications.value = bellNotifications.value.filter((n) => n.id !== id);
      total.value = Math.max(0, total.value - 1);
      if (removed && !removed.isRead) {
        unreadCount.value = Math.max(0, unreadCount.value - 1);
      }
      return true;
    } catch {
      toaster.addErrorMessage("Erreur lors de la suppression de la notification.");
      return false;
    }
  }

  async function deleteNotifications(ids: string[]) {
    const generation = accessGeneration;
    const toaster = useToasterStore();
    try {
      const response = await api.notificationControllerDeleteMany({ body: { ids } });
      if (generation !== accessGeneration) return false;
      if (!isApiSuccess(response)) {
        throw new Error("Erreur lors de la suppression des notifications");
      }
      const idSet = new Set(ids);
      const removedUnreadCount = notifications.value.filter((n) => idSet.has(n.id) && !n.isRead).length;
      notifications.value = notifications.value.filter((n) => !idSet.has(n.id));
      bellNotifications.value = bellNotifications.value.filter((n) => !idSet.has(n.id));
      total.value = Math.max(0, total.value - ids.length);
      unreadCount.value = Math.max(0, unreadCount.value - removedUnreadCount);
      return true;
    } catch {
      toaster.addErrorMessage("Erreur lors de la suppression des notifications.");
      return false;
    }
  }

  async function openEmailPreview(notificationId: string) {
    const generation = accessGeneration;
    const toaster = useToasterStore();
    const response = await api.notificationControllerFindEmail({
      path: { id: notificationId },
    });
    if (generation !== accessGeneration) return;
    if (response.data) {
      emailPreview.value = response.data;
    } else {
      toaster.addErrorMessage("Aucun e-mail n'est associé à cette notification.");
    }
  }

  function closeEmailPreview() {
    emailPreview.value = null;
  }

  return {
    resetNotifications,
    notifications,
    bellNotifications,
    fetchBellNotifications,
    total,
    unreadCount,
    isLoading,
    emailPreview,
    fetchNotifications,
    fetchUnreadCount,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    deleteNotifications,
    openEmailPreview,
    closeEmailPreview,
  };
});
