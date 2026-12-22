import { mount } from "@vue/test-utils";
import { reactive, nextTick, ref } from "vue";
import { NOTIFICATIONS_POLLING_INTERVAL_MS, useNotificationPolling } from "./use-notification-polling";

const refresh = vi.hoisted(() => vi.fn());
const context = ref("global");
const profile = reactive({ hasApplicationAccess: false });
vi.mock("@/stores/userStore", () => ({ useUserStore: () => profile }));
vi.mock("@/stores/notificationStore", () => ({ useNotificationStore: () => ({ fetchUnreadCount: refresh }) }));

function render() {
  return mount({
    setup() {
      useNotificationPolling(context);
      return () => null;
    },
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  refresh.mockReset();
  profile.hasApplicationAccess = false;
});
afterEach(() => vi.useRealTimers());

it("ne rafraîchit le compteur que pendant la période d'accès et réessaie après une erreur", async () => {
  refresh.mockRejectedValueOnce(new Error("réseau"));
  const app = render();
  expect(refresh).not.toHaveBeenCalled();
  profile.hasApplicationAccess = true;
  await nextTick();
  expect(refresh).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(NOTIFICATIONS_POLLING_INTERVAL_MS);
  expect(refresh).toHaveBeenCalledTimes(2);
  profile.hasApplicationAccess = false;
  await nextTick();
  await vi.advanceTimersByTimeAsync(NOTIFICATIONS_POLLING_INTERVAL_MS);
  expect(refresh).toHaveBeenCalledTimes(2);
  app.unmount();
});

it("partage un seul intervalle entre les montages et le retire au démontage", async () => {
  profile.hasApplicationAccess = true;
  const first = render();
  const second = render();
  expect(refresh).toHaveBeenCalledTimes(1);
  first.unmount();
  second.unmount();
  await vi.advanceTimersByTimeAsync(NOTIFICATIONS_POLLING_INTERVAL_MS);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("recompte immédiatement les notifications du nouveau périmètre sans dédoubler la surveillance", async () => {
  profile.hasApplicationAccess = true;
  const app = render();
  try {
    context.value = "restreint";
    await nextTick();
    expect(refresh).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(NOTIFICATIONS_POLLING_INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(3);
  } finally {
    app.unmount();
  }
});
