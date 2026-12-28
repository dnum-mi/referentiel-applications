import { createPinia, setActivePinia } from "pinia";
import { NotificationType, type NotificationDto } from "@/client/types.gen";
import { useNotificationStore } from "./notificationStore";

const { countUnread, findEmail, markAll, deleteOne, deleteMany, findAll, markOne, errorToast } = vi.hoisted(() => ({
  countUnread: vi.fn(),
  findEmail: vi.fn(),
  findAll: vi.fn(),
  markOne: vi.fn(),
  markAll: vi.fn(),
  deleteOne: vi.fn(),
  deleteMany: vi.fn(),
  errorToast: vi.fn(),
}));
vi.mock("@/api/index", () => ({
  default: {
    notificationControllerCountUnread: countUnread,
    notificationControllerFindEmail: findEmail,
    notificationControllerFindAll: findAll,
    notificationControllerMarkAsRead: markOne,
    notificationControllerMarkAllAsRead: markAll,
    notificationControllerDelete: deleteOne,
    notificationControllerDeleteMany: deleteMany,
  },
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage: errorToast }) }));

const notifications = ["alpha", "beta", "gamma"].map((id, index) => ({
  id,
  type: NotificationType.REPORT_CREATED,
  message: `Notification ${id}`,
  link: null,
  applicationId: null,
  createdAt: new Date("2026-10-13T09:00:00Z"),
  isRead: index === 2,
})) satisfies NotificationDto[];

beforeEach(() => {
  setActivePinia(createPinia());
  for (const mock of [countUnread, findEmail, markAll, deleteOne, deleteMany, findAll, markOne, errorToast]) mock.mockReset();
  const store = useNotificationStore();
  store.notifications = structuredClone(notifications);
  store.bellNotifications = structuredClone(notifications);
  store.total = 3;
  store.unreadCount = 2;
});

describe("Notifications — résultat explicite et conservation sur refus", () => {
  it.each(["mark-all", "delete-one", "delete-many"] as const)(
    "signale l’échec de %s sans modifier les données ou compteurs",
    async (action) => {
      const store = useNotificationStore();
      const mock = action === "mark-all" ? markAll : action === "delete-one" ? deleteOne : deleteMany;
      mock.mockResolvedValue({ response: { ok: false }, error: "refus" });
      const result =
        action === "mark-all"
          ? await store.markAllAsRead()
          : action === "delete-one"
            ? await store.deleteNotification("alpha")
            : await store.deleteNotifications(["alpha", "gamma"]);
      expect(result).toBe(false);
      expect(store.notifications).toEqual(notifications);
      expect(store.total).toBe(3);
      expect(store.unreadCount).toBe(2);
      expect(errorToast).toHaveBeenCalledOnce();
    },
  );

  it("confirme le marquage de toutes les notifications, sans changer leur nombre", async () => {
    markAll.mockResolvedValue({ response: { ok: true } });
    const store = useNotificationStore();
    expect(await store.markAllAsRead()).toBe(true);
    expect(store.notifications.every((notification) => notification.isRead)).toBe(true);
    expect(store.bellNotifications.every((n) => n.isRead)).toBe(true);
    expect(store.total).toBe(3);
    expect(store.unreadCount).toBe(0);
  });

  it("confirme chaque suppression et ne retire du compteur que les notifications non lues", async () => {
    deleteOne.mockResolvedValue({ response: { ok: true } });
    deleteMany.mockResolvedValue({ response: { ok: true } });
    const store = useNotificationStore();
    expect(await store.deleteNotification("alpha")).toBe(true);
    expect(store.notifications.map((notification) => notification.id)).toEqual(["beta", "gamma"]);
    expect(store.total).toBe(2);
    expect(store.unreadCount).toBe(1);
    expect(await store.deleteNotifications(["beta", "gamma"])).toBe(true);
    expect(store.notifications).toEqual([]);
    expect(store.total).toBe(0);
    expect(store.unreadCount).toBe(0);
    expect(errorToast).not.toHaveBeenCalled();
  });
});

describe("Filtrage des notifications", () => {
  it("transmet le type et garde la cloche et son compteur indépendants", async () => {
    const store = useNotificationStore();
    findAll.mockResolvedValueOnce({ response: { ok: true }, data: { results: [notifications[0]], total: 1 } });
    expect(await store.fetchNotifications(1, 2, "asc", NotificationType.REPORT_CREATED)).toBe(true);
    expect(findAll).toHaveBeenLastCalledWith({
      query: { page: 1, pageSize: 2, sortBy: "createdAt", order: "asc", type: NotificationType.REPORT_CREATED },
    });
    findAll.mockResolvedValueOnce({ data: { results: [notifications[1]], total: 3 } });
    await store.fetchBellNotifications();
    expect(findAll).toHaveBeenLastCalledWith({ query: { page: 0, pageSize: 10, sortBy: "createdAt", order: "desc" } });
    expect(store.notifications).toEqual([notifications[0]]);
    expect(store.bellNotifications).toEqual([notifications[1]]);
    expect(store.total).toBe(1);
    expect(store.unreadCount).toBe(2);
  });

  it("ignore une ancienne réponse après le retour à Tous", async () => {
    const store = useNotificationStore();
    let finish!: (value: unknown) => void;
    findAll.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const old = store.fetchNotifications(0, 15, "desc", NotificationType.REPORT_CREATED);
    findAll.mockResolvedValueOnce({ response: { ok: true }, data: { results: notifications, total: 3 } });
    expect(await store.fetchNotifications()).toBe(true);
    finish({ response: { ok: true }, data: { results: [], total: 0 } });
    expect(await old).toBe(false);
    expect(store.notifications).toEqual(notifications);
    expect(store.total).toBe(3);
    expect(store.isLoading).toBe(false);
    expect(findAll).toHaveBeenLastCalledWith({ query: { page: 0, pageSize: 15, sortBy: "createdAt", order: "desc", type: undefined } });
  });

  it.each([
    { response: { ok: false }, error: "refus" },
    { response: { ok: false }, data: { results: [], total: 0 } },
    { response: { ok: true }, error: "décodage", data: { results: [], total: 0 } },
    { response: { ok: true } },
  ])("ne confirme pas un résultat HTTP invalide et conserve les notifications", async (response) => {
    const store = useNotificationStore();
    findAll.mockResolvedValueOnce(response);
    expect(await store.fetchNotifications()).toBe(false);
    expect(store.notifications).toEqual(notifications);
    expect(store.total).toBe(3);
    expect(store.isLoading).toBe(false);
    expect(errorToast).toHaveBeenCalledOnce();
  });

  it("signale une erreur réseau sans rejeter la recherche ni perdre les résultats précédents", async () => {
    const store = useNotificationStore();
    findAll.mockRejectedValueOnce(new Error("réseau"));
    expect(await store.fetchNotifications()).toBe(false);
    expect(store.notifications).toEqual(notifications);
    expect(store.total).toBe(3);
    expect(store.isLoading).toBe(false);
    expect(errorToast).toHaveBeenCalledOnce();
  });

  it("ignore aussi l'échec d'une recherche remplacée pendant le chargement de la suivante", async () => {
    const store = useNotificationStore();
    let failOld!: (reason: Error) => void;
    let finishLatest!: (value: unknown) => void;
    findAll
      .mockImplementationOnce(() => new Promise((_, reject) => (failOld = reject)))
      .mockImplementationOnce(() => new Promise((resolve) => (finishLatest = resolve)));
    const old = store.fetchNotifications(0, 15, "desc", NotificationType.REPORT_CREATED);
    const latest = store.fetchNotifications();
    failOld(new Error("réseau"));
    expect(await old).toBe(false);
    expect(store.isLoading).toBe(true);
    expect(errorToast).not.toHaveBeenCalled();
    finishLatest({ response: { ok: true }, data: { results: [], total: 0 } });
    expect(await latest).toBe(true);
    expect(store.notifications).toEqual([]);
    expect(store.total).toBe(0);
    expect(store.isLoading).toBe(false);
  });

  it("synchronise la lecture et la suppression dans les deux listes", async () => {
    const store = useNotificationStore();
    markOne.mockResolvedValue({ response: { ok: true } });
    await store.markAsRead("alpha");
    expect(store.notifications[0].isRead).toBe(true);
    expect(store.bellNotifications[0].isRead).toBe(true);
    expect(store.unreadCount).toBe(1);
    deleteOne.mockResolvedValue({ response: { ok: true } });
    await store.deleteNotification("alpha");
    expect(store.bellNotifications.map((n) => n.id)).toEqual(["beta", "gamma"]);
  });
});

it("conserve l'état de la cloche et du compteur en l'absence de nouvelles données", async () => {
  const store = useNotificationStore();
  countUnread.mockResolvedValueOnce({ data: { count: 9 } }).mockResolvedValueOnce({});
  findAll.mockResolvedValueOnce({});
  await store.fetchUnreadCount();
  await store.fetchUnreadCount();
  await store.fetchBellNotifications();
  expect(store.unreadCount).toBe(9);
  expect(store.bellNotifications).toEqual(notifications);
});

it("ignore un élément lu de la cloche et conserve son compteur en cas de refus", async () => {
  const store = useNotificationStore();
  store.notifications = [];
  await store.markAsRead("gamma");
  expect(markOne).not.toHaveBeenCalled();
  markOne.mockResolvedValueOnce({ response: { ok: false } });
  await store.markAsRead("alpha");
  expect(errorToast).toHaveBeenCalledWith(expect.stringContaining("marquage"));
  expect(store.unreadCount).toBe(2);
  expect(store.bellNotifications[0].isRead).toBe(false);
});

it("ouvre et ferme le contenu du courriel et signale son absence", async () => {
  const store = useNotificationStore();
  const data = { subject: "Signalement", body: "Nouvelle demande" };
  findEmail.mockResolvedValueOnce({ data }).mockResolvedValueOnce({});
  await store.openEmailPreview("alpha");
  expect(findEmail).toHaveBeenCalledWith({ path: { id: "alpha" } });
  expect(store.emailPreview).toEqual(data);
  store.closeEmailPreview();
  expect(store.emailPreview).toBeNull();
  await store.openEmailPreview("beta");
  expect(errorToast).toHaveBeenCalledWith(expect.stringContaining("Aucun e-mail"));
});

it("purge l’historique, la cloche, le compteur et l’e-mail sur changement de périmètre, y compris les réponses tardives", async () => {
  const store = useNotificationStore();
  findAll.mockResolvedValue({ response: { ok: true }, data: { results: notifications, total: 3 } });
  countUnread.mockResolvedValue({ data: { count: 2 } });
  findEmail.mockResolvedValue({ data: { subject: "Signalement" } });
  await store.openEmailPreview("alpha");
  const pending = [store.fetchNotifications(), store.fetchBellNotifications(), store.fetchUnreadCount(), store.openEmailPreview("alpha")];
  store.resetNotifications();
  await Promise.all(pending);
  expect(store.notifications).toEqual([]);
  expect(store.bellNotifications).toEqual([]);
  expect(store.emailPreview).toBeNull();
  expect(store.total).toBe(0);
  expect(store.unreadCount).toBe(0);
  expect(store.isLoading).toBe(false);
  expect(errorToast).not.toHaveBeenCalled();
});

it("ignore les mutations de l’ancien périmètre après un rechargement", async () => {
  const store = useNotificationStore();
  for (const mock of [markAll, markOne, deleteOne, deleteMany]) mock.mockResolvedValue({ response: { ok: true } });
  const pending = [
    store.markAsRead("alpha"),
    store.markAllAsRead(),
    store.deleteNotification("alpha"),
    store.deleteNotifications(["beta"]),
  ];
  store.resetNotifications();
  store.notifications = structuredClone(notifications);
  store.total = 3;
  store.unreadCount = 2;
  await Promise.all(pending);
  expect(store.notifications).toEqual(notifications);
  expect(store.total).toBe(3);
  expect(store.unreadCount).toBe(2);
});
