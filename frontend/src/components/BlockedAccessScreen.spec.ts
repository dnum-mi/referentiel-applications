import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { routeNames } from "@/router/route-names";
import BlockedAccessScreen from "./BlockedAccessScreen.vue";
import ImpersonationBanner from "./ImpersonationBanner.vue";

enableAutoUnmount(afterEach);
const push = vi.fn();
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
const stop = vi.fn();
const identity = { userEmail: "a@example.org", adminEmail: "b@example.org" };
const store = { isImpersonating: false, impersonation: null as typeof identity | null, stopImpersonation: stop };
vi.mock("@/stores/userStore", () => ({ useUserStore: () => store }));
const modal = HTMLDialogElement.prototype;
const originals = Object.getOwnPropertyDescriptors(modal);
afterAll(() => {
  for (const key of ["showModal", "close"] as const) {
    if (originals[key]) Object.defineProperty(modal, key, originals[key]);
    else Reflect.deleteProperty(modal, key);
  }
});
beforeEach(() => {
  Object.defineProperties(modal, {
    showModal: {
      configurable: true,
      value: vi.fn(function (this: HTMLDialogElement) {
        this.open = true;
      }),
    },
    close: {
      configurable: true,
      value: vi.fn(function (this: HTMLDialogElement) {
        this.open = false;
      }),
    },
  });
});
function show(active: boolean) {
  return mount(BlockedAccessScreen, {
    attachTo: document.body,
    props: { active },
    global: { stubs: { DsfrButton: { props: ["label"], template: "<button>{{label}}</button>" } } },
  });
}
it("conserve le focus dans le dialogue puis le rend à la fermeture", async () => {
  const start = document.createElement("button");
  document.body.append(start);
  start.focus();
  const w = show(false);
  await w.setProps({ active: true });
  await flushPromises();
  const dialog = document.querySelector("dialog")!;
  const logout = dialog.querySelector("button")!;
  expect(dialog.open).toBe(true);
  expect(logout).toHaveFocus();
  for (const key of ["ArrowDown", "Tab"]) {
    start.focus();
    const event = new KeyboardEvent("keydown", { key, cancelable: true });
    dialog.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(key === "Tab");
  }
  expect(logout).toHaveFocus();
  expect(dialog.dispatchEvent(new Event("cancel", { cancelable: true }))).toBe(false);
  logout.click();
  expect(push).toHaveBeenCalledWith({ name: routeNames.LOGOUT });
  await w.setProps({ active: false });
  expect(start).toHaveFocus();
  start.remove();
});
it("annule une ouverture lorsque la vue disparaît avant le rendu", async () => {
  const w = show(true);
  w.unmount();
  await nextTick();
  expect(modal.showModal).not.toHaveBeenCalled();
});
it("ferme la fenêtre au démontage même si le contrôle précédent a disparu", async () => {
  const previous = document.createElement("button");
  document.body.append(previous);
  previous.focus();
  const w = show(true);
  await flushPromises();
  previous.remove();
  w.unmount();
  expect(modal.close).toHaveBeenCalledTimes(1);
  expect(document.querySelector("dialog")).toBeNull();
});
it("indique les deux identités et suspend le bouton d’arrêt pendant la demande", async () => {
  store.isImpersonating = true;
  store.impersonation = identity;
  const pending = Promise.withResolvers<void>();
  stop.mockReturnValueOnce(pending.promise);
  const w = mount(ImpersonationBanner);
  expect(w.text()).toContain(identity.adminEmail);
  expect(w.text()).toContain(identity.userEmail);
  await w.get("button").trigger("click");
  expect(w.get("button").element.disabled).toBe(true);
  pending.resolve();
  await flushPromises();
  expect(w.get("button").element.disabled).toBe(false);
  expect(stop).toHaveBeenCalledTimes(1);
});
it.each([true, false])("cache le bandeau si l’identité est absente (%s)", (active) => {
  store.isImpersonating = active;
  store.impersonation = null;
  expect(mount(ImpersonationBanner).find("button").exists()).toBe(false);
});
it("reprend un dialogue déjà ouvert sans restaurer le focus sur un élément SVG", async () => {
  const marker = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  marker.setAttribute("tabindex", "0");
  document.body.append(marker);
  marker.focus();
  try {
    expect(document.activeElement).toBe(marker);
    const w = show(true);
    const dialog = document.querySelector("dialog")!;
    dialog.open = true;
    await flushPromises();
    expect(modal.showModal).not.toHaveBeenCalled();
    expect(dialog.querySelector("button")).toHaveFocus();
    await w.setProps({ active: false });
    expect(marker).not.toHaveFocus();
  } finally {
    marker.remove();
  }
});
