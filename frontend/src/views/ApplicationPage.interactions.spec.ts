import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, reactive } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { Permission, Status } from "@/client";
import { ApplicationAccessDeniedError, FULL_READ_APP_PERMISSIONS } from "@/models/Application";
import ApplicationPage from "./ApplicationPage.vue";

const { fetchApplication, remove, subscribe, unsubscribe, find, success, error, title } = vi.hoisted(() => ({
  fetchApplication: vi.fn(),
  remove: vi.fn(),
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  find: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  title: vi.fn(),
}));
const state = reactive({
  subscribed: false,
  applications: {} as Record<string, ReturnType<typeof application>>,
  first: null as null | { createdAt?: string },
  last: null as null | { createdAt?: string },
});
function application() {
  return {
    id: "fiche",
    label: "Portail",
    myPerms: new Set<string>(FULL_READ_APP_PERMISSIONS),
    currentStatus: { status: Status.DECOMMISSIONED as Status, statusDate: "2026-03-14" },
    quality: 65,
    type: "business",
  };
}

vi.mock("@/api", () => ({ default: { relationControllerFindAll: find } }));
vi.mock("@/router", () => ({ setPageTitle: title, default: { push: vi.fn() } }));
vi.mock("@/stores/applicationStore", () => ({
  useApplicationStore: () => ({
    get applicationsById() {
      return state.applications;
    },
    fetchApplication,
    deleteApplication: remove,
  }),
}));
vi.mock("@/stores/userStore", () => ({
  useUserStore: () => ({
    isSubscribed: () => state.subscribed,
    subscribeToApp: subscribe,
    unsubscribeFromApp: unsubscribe,
    hasPermissions: () => true,
  }),
}));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addSuccessMessage: success, addErrorMessage: error }) }));
vi.mock("@/stores/metadataStore", () => ({
  useMetadataStore: () => ({
    metadataApplicationId: "fiche",
    get firstMetadata() {
      return state.first;
    },
    get lastMetadata() {
      return state.last;
    },
    getFirstAndLastMetadataByApplication: vi.fn(),
    resetFirstAndLastMetadata: vi.fn(),
  }),
}));

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.applications = { fiche: application() };
  state.first = null;
  state.last = null;
  state.subscribed = false;
  find.mockResolvedValue({ response: { ok: true }, data: [] });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function render(url = "/applications/fiche") {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/applications/:id", component: { template: "<div/>" } }],
  });
  await router.push(url);
  const wrapper = mount(ApplicationPage, {
    attachTo: document.body,
    global: {
      plugins: [router],
      stubs: {
        ApplicationOverview: true,
        ApplicationProductExport: true,
        AppLoader: true,
        DsfrModal: true,
        DsfrAlert: { name: "DsfrAlert", emits: ["close"], template: "<button @click=\"$emit('close')\">Masquer</button>" },
        DsfrButton: defineComponent({
          methods: {
            focus() {
              this.$el.focus();
            },
          },
          template: "<button><slot/></button>",
        }),
      },
    },
  });
  await flushPromises();
  return { wrapper, router };
}

it("montre le statut daté, l'IQ et le type puis retire uniquement le paramètre de création", async () => {
  const { wrapper, router } = await render("/applications/fiche?justCreated=true&tab=statuts");
  expect(router.currentRoute.value.query).toEqual({ tab: "statuts" });
  expect(wrapper.get('[data-testid="application-status-tag"]').text()).toContain("depuis le 14/03/2026");
  expect(wrapper.get('[data-testid="application-iq-tag"]').text()).toContain("65%");
  expect(wrapper.get('[data-testid="application-type-tag"]').text()).toContain("Métier");
  expect(wrapper.find('[data-testid="application-missing-rights-alert"]').exists()).toBe(false);
  expect(title).toHaveBeenCalledWith(expect.stringContaining("Portail"));
});

it("permet de masquer l'avertissement de lecture partielle", async () => {
  state.applications.fiche.myPerms = new Set([Permission.APP_READ]);
  const { wrapper } = await render();
  await wrapper.get('[data-testid="application-missing-rights-alert"]').trigger("click");
  expect(wrapper.find('[data-testid="application-missing-rights-alert"]').exists()).toBe(false);
});

it.each([true, false])("modifie l'abonnement et restitue le focus après la réponse (abonné=%s)", async (subscribed) => {
  state.subscribed = subscribed;
  const action = subscribed ? unsubscribe : subscribe;
  let finish!: () => void;
  action.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const { wrapper } = await render();
  const button = wrapper.get(subscribed ? ".fr-icon-notification-3-fill" : ".fr-icon-notification-3-line");
  await button.trigger("click");
  expect(action).toHaveBeenCalledExactlyOnceWith("fiche");
  expect(button.attributes("aria-busy")).toBe("true");
  state.subscribed = !subscribed;
  finish();
  await flushPromises();
  expect(button.attributes("aria-busy")).toBe("false");
  expect(button.text()).toContain(subscribed ? "S'abonner" : "Abonné(e)");
  expect(document.activeElement).toBe(button.element);
});

it("permet de réessayer après un refus d'abonnement", async () => {
  subscribe.mockRejectedValueOnce(new Error("refus"));
  const { wrapper } = await render();
  const button = wrapper.get(".fr-icon-notification-3-line");
  await button.trigger("click");
  await flushPromises();
  expect(button.attributes("disabled")).toBeUndefined();
  expect(button.text()).toContain("S'abonner");
  expect(document.activeElement).toBe(button.element);
});

it.each(["disponible", "refusé", "absent"])("confirme la copie seulement si le presse-papier répond (%s)", async (status) => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  if (status === "refusé") writeText.mockRejectedValueOnce(new Error("indisponible"));
  vi.stubGlobal("navigator", { ...navigator, clipboard: status === "absent" ? undefined : { writeText } });
  const { wrapper } = await render();
  await wrapper.get('[data-testid="application-copy-link-btn"]').trigger("click");
  await flushPromises();
  if (status === "disponible") {
    expect(writeText).toHaveBeenCalledWith(globalThis.location.href);
    expect(success).toHaveBeenCalledWith(expect.stringContaining("Lien copié"));
    expect(error).not.toHaveBeenCalled();
  } else {
    expect(success).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(expect.stringContaining("Impossible de copier"));
  }
});

it("retire les commandes périmées si la fiche ne peut pas être actualisée après une modification", async () => {
  const { wrapper } = await render();
  fetchApplication.mockRejectedValueOnce(new Error("accès perdu"));
  wrapper.getComponent({ name: "ApplicationOverview" }).vm.$emit("update:application");
  await flushPromises();
  expect(fetchApplication).toHaveBeenCalledTimes(2);
  expect(wrapper.find('[data-testid="application-profile"]').exists()).toBe(false);
  expect(wrapper.get('[role="alert"]').text()).toContain("Impossible de charger");
});

it("affiche l'échec de chargement initial sans présenter de données périmées", async () => {
  state.applications = {};
  fetchApplication.mockRejectedValueOnce(new Error("absente"));
  const { wrapper } = await render();
  expect(wrapper.get('[role="alert"]').text()).toContain("Impossible de charger");
  expect(wrapper.find('[data-testid="application-profile"]').exists()).toBe(false);
  expect(title).not.toHaveBeenCalled();
});

it.each(["first", "last"] as const)("affiche les métadonnées partielles sans inventer d'auteur ou de date (%s)", async (key) => {
  state[key] = {};
  const { wrapper } = await render();
  const highlight = wrapper.get('[data-testid="application-metadata-highlight"]');
  expect(highlight.text()).toContain("inconnue (inconnu)");
  expect(highlight.findAll("p")).toHaveLength(1);
});

it.each([true, false])("conserve le profil sans tag de remplacement quand la liste est vide ou refusée (%s)", async (ok) => {
  find.mockResolvedValueOnce({ response: { ok } });
  const { wrapper } = await render();
  expect(wrapper.get("h1").text()).toBe("Portail");
  expect(wrapper.find('[data-testid="application-replaced-by-tag"]').exists()).toBe(false);
  expect(console.error).toHaveBeenCalledTimes(ok ? 0 : 1);
});

it.each(["départ", "nouvelle requête"])("ignore un refus tardif de chargement des remplacements après %s", async (reason) => {
  let refuse!: (error: Error) => void;
  find.mockReturnValueOnce(
    new Promise((_, reject) => {
      refuse = reject;
    }),
  );
  const { wrapper } = await render();
  if (reason === "départ") wrapper.unmount();
  else state.applications.fiche.currentStatus.status = Status.IN_PRODUCTION;
  await flushPromises();
  refuse(new Error("ancienne fiche"));
  await flushPromises();
  expect(console.error).not.toHaveBeenCalled();
});

it("ne supprime pas la fiche si l'action est invoquée sans nom confirmé", async () => {
  const { wrapper } = await render();
  await wrapper.get('[data-testid="application-delete-btn"]').trigger("click");
  const modal = wrapper.getComponent({ name: "DsfrModal" });
  const action = modal.props("actions")[0];
  expect(action.disabled).toBe(true);
  await action.onClick();
  expect(remove).not.toHaveBeenCalled();
});

it("refuse la fiche sans annoncer le libellé en cache et propose le retour au catalogue", async () => {
  state.first = { createdAt: "2026-03-14" };
  fetchApplication.mockRejectedValueOnce(new ApplicationAccessDeniedError());
  const { wrapper } = await render();
  expect(wrapper.get('[role="alert"] h1').text()).toBe("Accès refusé");
  expect(wrapper.get('[role="alert"] a').attributes("href")).toBe("/recherche-application");
  expect(wrapper.text()).not.toContain("Portail");
  expect(wrapper.find('[data-testid="application-profile"]').exists()).toBe(false);
  expect(wrapper.find('[data-testid="application-metadata-highlight"]').exists()).toBe(false);
  expect(title).toHaveBeenCalledExactlyOnceWith("Accès refusé");
  expect(find).not.toHaveBeenCalled();
});

it("ignore un refus reçu après avoir quitté la fiche", async () => {
  let refuse!: (err: Error) => void;
  fetchApplication.mockReturnValueOnce(
    new Promise((_, reject) => {
      refuse = reject;
    }),
  );
  const { wrapper } = await render();
  wrapper.unmount();
  refuse(new ApplicationAccessDeniedError());
  await flushPromises();
  expect(title).not.toHaveBeenCalled();
});
