import { enableAutoUnmount, flushPromises, shallowMount } from "@vue/test-utils";
import { ref } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import App from "./App.vue";
import { routeNames } from "./router/route-names";

const { profile, config, notify, update, closePreview, configure, scheme } = vi.hoisted(() => ({
  profile: {
    authenticated: true,
    sessionInitialized: true,
    hasApplicationAccess: true,
    isAuthDowngraded: false,
    canListTechnologies: true,
    user: undefined as { id: string } | undefined,
    hasPermissions: vi.fn(),
    fetchUser: vi.fn(),
    requireStrongAuth: vi.fn(),
  },
  config: vi.fn(),
  notify: { messages: [], addErrorMessage: vi.fn(), removeMessage: vi.fn() },
  update: vi.fn(),
  closePreview: vi.fn(),
  configure: vi.fn(),
  scheme: vi.fn(),
}));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => profile }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => notify }));
vi.mock("@/stores/notificationStore", () => ({ useNotificationStore: () => ({ emailPreview: null, closeEmailPreview: closePreview }) }));
vi.mock("@/router", () => ({ isTabNavigation: () => false }));
vi.mock("@/services/authentication", () => ({ USER_MANAGER: {} }));
vi.mock("@/services/config", () => ({ getConfig: config }));
vi.mock("@/api/init-clients", () => ({ configureClients: configure }));
vi.mock("@/composables/use-app-update", () => ({ useAppUpdate: () => ({ needRefresh: true, updateServiceWorker: update }) }));
vi.mock("@/composables/use-notification-polling", () => ({ useNotificationPolling: vi.fn() }));
vi.mock("@/composables/use-maintenance-mode", () => ({ useMaintenanceMode: () => ({ maintenanceMode: false }) }));
vi.mock("@gouvminint/vue-dsfr", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@gouvminint/vue-dsfr")>()),
  useScheme: scheme,
}));

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.resetAllMocks();
  Object.assign(profile, { authenticated: true, sessionInitialized: true, hasApplicationAccess: true, isAuthDowngraded: false });
  profile.hasPermissions.mockReturnValue(true);
  config.mockResolvedValue({ environmentLabel: "Recette" });
});

async function render() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/recherche-application", name: routeNames.SEARCHAPP, component: { template: "<h1>Page</h1>" } }],
  });
  await router.push({ name: routeNames.SEARCHAPP });
  const wrapper = shallowMount(App, {
    attachTo: document.body,
    global: {
      plugins: [router],
      stubs: {
        DsfrHeader: {
          name: "DsfrHeader",
          props: ["quickLinks"],
          template:
            '<header><button id="button-menu">Menu</button><slot/><slot name="before-quick-links"/><slot name="after-quick-links"/><slot name="mainnav"/></header>',
        },
        DsfrNavigation: { template: '<nav><a href="/profil">Profil</a></nav>' },
        DsfrSkipLinks: {
          name: "DsfrSkipLinks",
          props: ["links"],
          template: `<nav><a v-for="link in links" :key="link.id" :href="'#' + link.id"><span>{{ link.text }}</span></a></nav>`,
        },
      },
    },
  });
  await flushPromises();
  return wrapper;
}

it("présente les commandes d'administration, la recherche, la cloche et la version de recette", async () => {
  const wrapper = await render();
  expect(wrapper.getComponent({ name: "DsfrHeader" }).props("quickLinks")[0]).toMatchObject({
    label: "Admin",
    to: { name: routeNames.ADMINPAGE },
  });
  expect(wrapper.get('[data-testid="environment-badge"]').attributes("label")).toBe("Recette");
  expect(wrapper.findComponent({ name: "NotificationBell" }).exists()).toBe(true);
  expect(wrapper.findComponent({ name: "SearchHeader" }).exists()).toBe(true);
  expect(wrapper.get('a[href="#app-search-shortcut"]').text()).toBe("Aller à la recherche");
  const options = configure.mock.calls[0][1];
  expect(options.isAuthDowngraded()).toBe(false);
  wrapper.getComponent({ name: "EmailPreviewModal" }).vm.$emit("close");
  expect(closePreview).toHaveBeenCalledOnce();
  wrapper.getComponent({ name: "AppToaster" }).vm.$emit("close-message", "notification");
  expect(notify.removeMessage).toHaveBeenCalledWith("notification");
  await wrapper.getComponent({ name: "AppUpdateNotice" }).props("update")();
  expect(update).toHaveBeenCalledWith(true);
});

it("propose une nouvelle vérification du profil et explique l'indisponibilité de la configuration", async () => {
  profile.hasApplicationAccess = false;
  config.mockRejectedValueOnce(new Error("réseau"));
  const wrapper = await render();
  await wrapper.get('[data-testid="access-verification"] button').trigger("click");
  expect(profile.fetchUser).toHaveBeenCalledOnce();
  expect(wrapper.findComponent({ name: "SearchHeader" }).exists()).toBe(false);
  expect(wrapper.find('a[href="#app-search-shortcut"]').exists()).toBe(false);
  expect(notify.addErrorMessage).toHaveBeenCalledWith(expect.stringContaining("configuration"));
});

it("réserve la page au message de refus global quand le niveau est insuffisant", async () => {
  profile.isAuthDowngraded = true;
  profile.hasApplicationAccess = false;
  config.mockResolvedValueOnce(new Error("configuration indisponible"));
  const wrapper = await render();
  expect(wrapper.findComponent({ name: "WeakAuthBanner" }).exists()).toBe(true);
  expect(wrapper.find('[data-testid="access-verification"]').exists()).toBe(false);
  expect(wrapper.find('[data-testid="environment-badge"]').exists()).toBe(false);
});

it("annonce le thème courant et permet d'alterner les deux modes", async () => {
  const theme = ref("light");
  const change = vi.fn((next: string) => {
    theme.value = next;
  });
  scheme.mockReturnValueOnce({ theme, setScheme: change });
  const wrapper = await render();
  const control = () => wrapper.getComponent({ name: "DsfrFooter" }).props("afterMandatoryLinks")[0];
  expect(control()["aria-label"]).toContain("actuellement en mode clair");
  control().onClick();
  await wrapper.vm.$nextTick();
  expect(theme.value).toBe("dark");
  expect(control()["aria-label"]).toContain("actuellement en mode sombre");
  control().onClick();
  expect(theme.value).toBe("light");
});

it("conserve le bouton de présentation sans erreur si le thème est indisponible", async () => {
  const wrapper = await render();
  const control = wrapper.getComponent({ name: "DsfrFooter" }).props("afterMandatoryLinks")[0];
  expect(() => control.onClick()).not.toThrow();
  expect(control["aria-label"]).toContain("actuellement en mode clair");
});

it("dirige les raccourcis vers la commande mobile ou le premier lien de navigation visible", async () => {
  const wrapper = await render();
  const skip = wrapper.getComponent({ name: "DsfrSkipLinks" });
  const click = (selector: string) => {
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    skip.get(selector).element.dispatchEvent(event);
    return event.defaultPrevented;
  };
  skip.vm.$emit("click", new MouseEvent("click"));
  expect(click('a[href="#app-search-shortcut"]')).toBe(true);
  expect(click('a[href="#footer"]')).toBe(false);
  expect(click('a[href="#header-nav"] span')).toBe(true);
  expect(document.activeElement).toBe(wrapper.get("#header-nav a").element);
  const menu = wrapper.get("#button-menu").element;
  vi.spyOn(menu, "getClientRects").mockReturnValue([new DOMRect(0, 0, 100, 30)] as unknown as DOMRectList);
  expect(click('a[href="#header-nav"] span')).toBe(true);
  expect(document.activeElement).toBe(menu);
  wrapper.get("#header-nav").element.remove();
  menu.remove();
  expect(click('a[href="#header-nav"] span')).toBe(false);
});
