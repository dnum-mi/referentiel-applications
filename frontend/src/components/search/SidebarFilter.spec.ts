import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { nextTick, reactive, ref } from "vue";
import { Roles } from "@/client/types.gen";
import SidebarFilter from "./SidebarFilter.vue";

const isMobile = ref(false);
const route = { path: "/recherche-application" };
const setFilter = vi.fn();
const resetFilters = vi.fn();
const hasActiveFilters = vi.fn();
vi.mock("@vueuse/core", async (original) => ({ ...(await original<typeof import("@vueuse/core")>()), useMediaQuery: () => isMobile }));
const canListTechnologies = ref(false);
const user = reactive({ email: "synthetique@example.test", role: Roles.READER as Roles, scopeOrganizationId: null as string | null });
beforeEach(() => {
  user.role = Roles.READER;
  user.scopeOrganizationId = null;
  canListTechnologies.value = false;
  isMobile.value = false;
  route.path = "/recherche-application";
  vi.clearAllMocks();
  hasActiveFilters.mockReturnValue(false);
});

vi.mock("@/composables/use-application-search", () => ({
  DEFAULT_FILTERS: {},
  useApplicationSearch: () => ({
    filters: ref({}),
    hasActiveFilters,
    total: ref(45),
    resetFilters,
    setFilter,
    TIME_DEFAULT_FILTERS: { page: 0, pageSize: 0 },
  }),
}));
vi.mock("@/composables/use-mdit-campaigns", () => ({ useMditCampaigns: () => ({ latestYear: ref(2026) }) }));
vi.mock("@/stores/statisticsStore", () => ({ useStatisticsStore: () => ({ totalApplications: 45, technicalDebtPointTotal: 0 }) }));
vi.mock("@/stores/userStore", () => ({
  useUserStore: () => ({
    user,
    get canListTechnologies() {
      return canListTechnologies.value;
    },
  }),
}));
vi.mock("vue-router", () => ({ useRoute: () => route }));

enableAutoUnmount(afterEach);

function renderSidebar() {
  return mount(SidebarFilter, {
    attachTo: document.body,
    global: {
      stubs: {
        VIcon: true,
        SavedFiltersPanel: true,
        BusinessDivisionSearch: true,
        CampaignFilter: true,
        ApplicationFilter: { template: '<label>Nom synthétique<input type="text" /></label>' },
        PriorityRestartFilter: true,
        StatusFilter: true,
        ActorFilter: true,
        HostingFilter: true,
        ComplianceFilter: true,
        RelationFilter: true,
        DataFilter: true,
        QualityFilter: true,
      },
    },
  });
}

describe("SidebarFilter — vrais accordéons DSFR", () => {
  it("expose l’état fermé de chacun des dix panneaux dès le premier rendu", () => {
    const wrapper = renderSidebar();
    expect(wrapper.find('[data-testid="sidebar-reset-filters-button"]').exists()).toBe(false);
    const buttons = wrapper.findAll(".fr-accordion__btn");
    expect(buttons).toHaveLength(10);
    for (const button of buttons) {
      expect(button.attributes("aria-expanded")).toBe("false");
      const panel = wrapper.get(`[id="${button.attributes("aria-controls")}"]`);
      expect(panel.classes()).not.toContain("fr-collapse--expanded");
    }
  });

  it("synchronise ouverture, fermeture et réouverture sans refermer un autre filtre ni perdre le focus", async () => {
    const wrapper = renderSidebar();
    const general = wrapper.get<HTMLButtonElement>('[data-testid="sidebar-accordion-general"] button');
    const quality = wrapper.get('[data-testid="sidebar-accordion-quality"] button');
    general.element.focus();
    await general.trigger("click");
    expect(general.attributes("aria-expanded")).toBe("true");
    expect(general.element).toHaveFocus();
    await wrapper.get('[data-testid="sidebar-accordion-general"] input').setValue("Alpha");
    expect(general.attributes("aria-expanded")).toBe("true");
    await quality.trigger("click");
    expect(quality.attributes("aria-expanded")).toBe("true");
    expect(general.attributes("aria-expanded")).toBe("true");
    await general.trigger("click");
    expect(general.attributes("aria-expanded")).toBe("false");
    expect(quality.attributes("aria-expanded")).toBe("true");
    expect(general.element).toHaveFocus();
    await general.trigger("click");
    expect(general.attributes("aria-expanded")).toBe("true");
    expect(quality.attributes("aria-expanded")).toBe("true");
  });

  it("applique au filtre Technologies le même état DSFR sans refermer un autre panneau", async () => {
    canListTechnologies.value = true;
    const wrapper = renderSidebar();
    const technology = wrapper.get<HTMLButtonElement>('[data-testid="sidebar-accordion-technologies"] button');
    const quality = wrapper.get('[data-testid="sidebar-accordion-quality"] button');
    expect(technology.attributes("aria-expanded")).toBe("false");
    technology.element.focus();
    await technology.trigger("click");
    expect(technology.attributes("aria-expanded")).toBe("true");
    expect(technology.element).toHaveFocus();
    await quality.trigger("click");
    expect(quality.attributes("aria-expanded")).toBe("true");
    expect(technology.attributes("aria-expanded")).toBe("true");
    await technology.trigger("click");
    expect(technology.attributes("aria-expanded")).toBe("false");
    expect(quality.attributes("aria-expanded")).toBe("true");
  });
});

it("rend le focus au bouton de filtres lors du passage en affichage mobile", async () => {
  hasActiveFilters.mockReturnValue(true);
  const wrapper = renderSidebar();
  const toggle = wrapper.get(".sidebar-toggle");
  const reset = wrapper.get<HTMLButtonElement>('[data-testid="sidebar-reset-filters-button"]');
  reset.element.focus();
  isMobile.value = true;
  await flushPromises();
  expect(toggle.element).toHaveFocus();
  expect(toggle.text()).toContain("Ouvrir");
  await toggle.trigger("click");
  expect(toggle.text()).toContain("Fermer");
  expect(toggle.attributes("aria-expanded")).toBe("true");
  isMobile.value = false;
  await flushPromises();
  expect(toggle.attributes("aria-expanded")).toBe("true");
  await reset.trigger("click");
  expect(resetFilters).toHaveBeenLastCalledWith(undefined);
  expect(wrapper.get(".sidebar-header h2").element).toHaveFocus();
});

it.each([false, true])("associe l’aide de Mes applications au champ selon le rôle effectif (mobile = %s)", async (mobile) => {
  isMobile.value = mobile;
  user.role = Roles.ADMIN;
  user.scopeOrganizationId = "TOTO/TUTU";
  const wrapper = renderSidebar();
  if (mobile) await wrapper.get(".sidebar-toggle").trigger("click");
  const input = wrapper.get('[data-testid="my-apps-filter-toggle"] input').element;
  expect(input).toHaveAccessibleName("Mes Applications");
  expect(input).toHaveAccessibleDescription("Les applications dont vous êtes acteur ou que vous administrez dans votre périmètre.");
  const subscriptions = wrapper.get('[data-testid="my-apps-filter-toggle-subscribed"] input').element;
  expect(subscriptions).toHaveAccessibleName("Mes Abonnements");
  expect(subscriptions).toHaveAccessibleDescription("Affiche uniquement les applications auxquelles vous êtes abonné.");
  for (const field of [input, subscriptions]) {
    const help = wrapper.get(`button[aria-describedby="${field.getAttribute("aria-describedby")}"]`);
    expect(help.element).toHaveAccessibleName(/Afficher l’aide sur le filtre/);
    await help.trigger("click");
    expect(setFilter).not.toHaveBeenCalled();
  }

  user.scopeOrganizationId = null;
  await nextTick();
  expect(input).toHaveAccessibleDescription("Inclut toutes les applications auxquelles vous avez accès.");

  user.role = Roles.READER;
  user.scopeOrganizationId = "TOTO/TUTU";
  await nextTick();
  expect(input).toHaveAccessibleDescription("Inclut les applications où vous êtes acteur à titre individuel ou via un groupe.");
  expect(wrapper.find(".fr-hint-text").exists()).toBe(false);
});

it("réinitialise la vue TIME sur la campagne la plus récente et relaie les filtres de portefeuille", async () => {
  route.path = "/time";
  hasActiveFilters.mockReturnValue(true);
  const wrapper = renderSidebar();
  await wrapper.setProps({ type: "technicalDebtPoints" });
  expect(wrapper.get(".total-count").text()).toContain("0 application(s)");
  await wrapper.get('[data-testid="sidebar-reset-filters-button"]').trigger("click");
  expect(resetFilters).toHaveBeenLastCalledWith({ page: 0, pageSize: 0, millesime: 2026, myApplications: false });
  for (const [testId, key] of [
    ["my-apps-filter-toggle", "myApplications"],
    ["my-apps-filter-toggle-subscribed", "subscribersEmail"],
  ]) {
    const input = wrapper.get(`[data-testid="${testId}"] input`);
    await input.setValue(true);
    expect(setFilter).toHaveBeenLastCalledWith({ [key]: true, page: 0 });
    await input.setValue(false);
    expect(setFilter).toHaveBeenLastCalledWith({ [key]: undefined, page: 0 });
  }
  wrapper.getComponent({ name: "BusinessDivisionSearch" }).vm.$emit("update:businessDivisionIds", ["direction"]);
  expect(setFilter).toHaveBeenLastCalledWith({ businessDivisionId: ["direction"], page: 0 });
});

it("conserve le périmètre imposé lors de la réinitialisation de TIME", async () => {
  route.path = "/time";
  hasActiveFilters.mockReturnValue(true);
  const wrapper = renderSidebar();
  await wrapper.setProps({ isLockMyPermission: true });
  expect(hasActiveFilters).toHaveBeenLastCalledWith(2026, true);
  expect(wrapper.get('[data-testid="my-apps-filter-toggle"] input').element).toBeDisabled();
  await wrapper.get('[data-testid="sidebar-reset-filters-button"]').trigger("click");
  expect(resetFilters).toHaveBeenLastCalledWith({ page: 0, pageSize: 0, millesime: 2026, myApplications: true });
});
