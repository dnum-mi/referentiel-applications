import { enableAutoUnmount, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { Permission, Roles, type UserWithPermissions } from "@/client/types.gen";
import ApplicationSearchPage from "./ApplicationSearchPage.vue";

const state = await vi.hoisted(async () => {
  const { ref, reactive } = await import("vue");
  return {
    isLoading: ref(false),
    total: ref(45),
    page: ref(0),
    pageSize: ref(15),
    averageIq: ref<number | null>(60),
    error: ref<string | null>(null),
    count: vi.fn(),
    searchApplications: vi.fn().mockResolvedValue(undefined),
    userStore: reactive({ hasApplicationAccess: true, user: undefined as Partial<UserWithPermissions> | undefined }),
  };
});
vi.mock("@/composables/use-application-search", () => ({ useApplicationSearch: () => state }));
vi.mock("@/stores/statisticsStore", () => ({ useStatisticsStore: () => ({ countApplications: state.count }) }));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => state.userStore }));
vi.mock("@/components/ApplicationSearchActions.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/ColumnCustomization.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/ApplicationTableView.vue", () => ({ default: { template: "<div />" } }));
vi.mock("@/components/search/SidebarFilter.vue", () => ({ default: { template: "<div />" } }));
enableAutoUnmount(afterEach);
afterEach(() => vi.restoreAllMocks());

beforeEach(() => {
  state.isLoading.value = false;
  state.total.value = 45;
  state.page.value = 0;
  state.pageSize.value = 15;
  state.averageIq.value = 60;
  state.error.value = null;
  state.count.mockClear();
  state.searchApplications.mockClear();
  state.userStore.hasApplicationAccess = true;
  state.userStore.user = {
    id: "reader",
    role: Roles.READER,
    permissions: [Permission.TECHNOLOGY_READ],
    additionalPermissions: [],
    scopeOrganizationId: null,
  };
});

function mountPage() {
  return mount(ApplicationSearchPage, { global: { stubs: { AppLoader: true, SidebarFilters: true } } });
}

it("relance une seule recherche après changement des droits sur la page déjà montée", async () => {
  const wrapper = mountPage();
  expect(state.searchApplications).toHaveBeenCalledOnce();
  state.searchApplications.mockClear();
  const page = wrapper.get('[data-testid="application-view"]').element;

  state.userStore.user!.role = Roles.VISITOR;
  state.userStore.user!.permissions = [];
  state.userStore.user!.scopeOrganizationId = "restricted-scope";
  await nextTick();

  expect(state.searchApplications).toHaveBeenCalledExactlyOnceWith();
  expect(wrapper.get('[data-testid="application-view"]').element).toBe(page);
});

it("ne relance pas la recherche après un renouvellement identique ni après perte d'accès", async () => {
  mountPage();
  state.searchApplications.mockClear();

  state.userStore.user = { ...state.userStore.user, emailNotificationsEnabled: true };
  await nextTick();
  expect(state.searchApplications).not.toHaveBeenCalled();

  state.userStore.hasApplicationAccess = false;
  await nextTick();
  expect(state.searchApplications).not.toHaveBeenCalled();
});

it("annonce le chargement puis le nombre de résultats sans relire toute la table", async () => {
  const wrapper = mount(ApplicationSearchPage, {
    global: {
      stubs: {
        AppLoader: true,
        ApplicationSearchActions: true,
        ApplicationTableView: true,
        SidebarFilters: true,
      },
    },
  });
  const status = wrapper.get('[data-testid="application-results-status"]');
  expect(status.element).toHaveAttribute("aria-live", "polite");
  expect(status.text()).toBe("45 applications trouvées. Page 1 sur 3.");
  expect(wrapper.get("#application-results").attributes("aria-live")).toBeUndefined();
  state.isLoading.value = true;
  await nextTick();
  expect(status.text()).toBe("Chargement des résultats…");
  expect(status.element.closest('[aria-busy="true"]')).toBeNull();
  state.page.value = 1;
  state.isLoading.value = false;
  await nextTick();
  expect(status.text()).toBe("45 applications trouvées. Page 2 sur 3.");
  state.total.value = 1;
  state.isLoading.value = false;
  await nextTick();
  expect(status.text()).toBe("1 application trouvée. Page 1 sur 1.");
  state.error.value = "La requête a été refusée";
  await nextTick();
  expect(status.text()).toBe("La recherche a échoué. Les résultats n’ont pas été actualisés.");
});

it("affiche un score arrondi puis une valeur inconnue et borne le numéro de page hors pagination", async () => {
  state.page.value = 1;
  state.pageSize.value = 0;
  state.total.value = 9;
  state.averageIq.value = 87.55;
  state.count.mockRejectedValueOnce(new Error("compteur indisponible"));
  const wrapper = mountPage();
  await nextTick();
  expect(wrapper.get('[data-testid="application-results-status"]').text()).toContain("Page 1 sur 1");
  expect(wrapper.get(".average-iq__value").text()).toBe("87.6%");
  state.averageIq.value = null;
  await nextTick();
  expect(wrapper.get(".average-iq__value").text()).toBe("-");
});

it("garde la recherche montée lorsque la requête échoue après changement de contexte", async () => {
  state.searchApplications.mockRejectedValueOnce(new Error("initiale")).mockRejectedValueOnce(new Error("relance"));
  const wrapper = mountPage();
  state.userStore.user = { ...state.userStore.user, id: "nouveau" };
  state.error.value = "indisponible";
  await nextTick();
  expect(state.searchApplications).toHaveBeenCalledTimes(2);
  expect(wrapper.get('[data-testid="application-results-status"]').text()).toContain("a échoué");
});

it.each([320, 720, 1280])("conserve le tableau et ses commandes à une largeur CSS de %i px", async (width) => {
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
    matches: query === "(max-width: 768px)" && width <= 768,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
  }));
  const wrapper = mountPage();
  await nextTick();
  expect(wrapper.find('[data-testid="application-table-view"]').exists()).toBe(true);
  expect(wrapper.find('[data-testid="application-card-view"]').exists()).toBe(false);
});

it.each([0, 12])("nomme la page et la liste même avec %i résultat(s)", (total) => {
  state.total.value = total;
  const wrapper = mountPage();
  expect(wrapper.findAll("h1").map((title) => title.text())).toEqual(["Applications"]);
  const section = wrapper.get("#application-results");
  const title = section.get("h2:first-child");
  expect(title.text()).toBe("Liste des applications");
  expect(section.get('[data-testid="column-customization"]').element.previousElementSibling).toBe(title.element);
  expect(section.attributes("aria-labelledby")).toBe(title.attributes("id"));
  expect(section.find('[data-testid="application-table-view"]').exists()).toBe(true);
});
