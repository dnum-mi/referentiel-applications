import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { createMemoryHistory, createRouter } from "vue-router";
import { Permission } from "@/client";
import ApplicationPage from "./ApplicationPage.vue";

vi.mock("@/router", () => ({ setPageTitle: vi.fn(), default: { push: vi.fn() } }));
vi.mock("@/stores/applicationStore", () => ({
  useApplicationStore: () => ({
    applicationsById: { atlas: { id: "atlas", label: "Atlas", myPerms: new Set([Permission.APP_READ]) } },
    fetchApplication: vi.fn(),
  }),
}));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => ({ isSubscribed: () => false, hasPermissions: () => false }) }));
vi.mock("@/stores/metadataStore", () => ({ useMetadataStore: () => ({ resetFirstAndLastMetadata: vi.fn() }) }));
vi.mock("@/stores/toasterStore", () => ({ useToasterStore: () => ({ addErrorMessage: vi.fn() }) }));

enableAutoUnmount(afterEach);

const catalogue = "/recherche-application";
const filtered = catalogue + "?q=navettes+bleues&tag=Atlas&page=2&pageSize=30&sortBy=label&order=desc";

it.each([
  { previous: filtered, expected: filtered },
  { previous: catalogue, expected: catalogue },
  { previous: null, expected: catalogue },
  { previous: "/recherche-application-archive?page=3", expected: catalogue },
  { previous: "/applications/autre", expected: catalogue },
])("retourne à la liste depuis la fiche après une visite de $previous", async ({ previous, expected }) => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/applications/:id", component: ApplicationPage },
      { path: catalogue, component: { template: "<div />" } },
    ],
  });
  await router.push({ path: "/applications/atlas", state: { back: previous } });
  const page = mount(ApplicationPage, {
    global: {
      plugins: [router],
      stubs: { ApplicationOverview: true, ApplicationProductExport: true, AppLoader: true, DsfrModal: true },
    },
  });
  await flushPromises();
  const link = page.get('[data-testid="back-to-applications"]');
  expect(link.text()).toBe("Retour à la liste des applications");
  expect(link.attributes("href")).toBe(expected);
  await link.trigger("click");
  await flushPromises();
  expect(router.currentRoute.value.fullPath).toBe(expected);
});
