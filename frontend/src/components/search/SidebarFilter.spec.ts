import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { DsfrToggleSwitch } from "@gouvminint/vue-dsfr";
import SidebarFilter from "./SidebarFilter.vue";

const isMobile = ref(false);
const route = { path: "/recherche-application" };
const setFilter = vi.fn();
const resetFilters = vi.fn();
const hasActiveFilters = vi.fn();
vi.mock("@vueuse/core", async (original) => ({ ...(await original<typeof import("@vueuse/core")>()), useMediaQuery: () => isMobile }));
const canListTechnologies = ref(false);
beforeEach(() => {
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
    user: { email: "synthetique@example.test" },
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

it("réinitialise la vue TIME sur la campagne la plus récente et relaie les filtres de portefeuille", async () => {
  route.path = "/time";
  hasActiveFilters.mockReturnValue(true);
  const wrapper = renderSidebar();
  await wrapper.setProps({ type: "technicalDebtPoints" });
  expect(wrapper.get(".total-count").text()).toContain("0 application(s)");
  await wrapper.get('[data-testid="sidebar-reset-filters-button"]').trigger("click");
  expect(resetFilters).toHaveBeenLastCalledWith({ page: 0, pageSize: 0, millesime: 2026, myApplications: false });
  const switches = wrapper.findAllComponents(DsfrToggleSwitch);
  for (const [index, key] of ["myApplications", "subscribersEmail"].entries()) {
    switches[index].vm.$emit("update:modelValue", true);
    expect(setFilter).toHaveBeenLastCalledWith({ [key]: true, page: 0 });
    switches[index].vm.$emit("update:modelValue", false);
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
  expect(wrapper.getComponent(DsfrToggleSwitch).props("disabled")).toBe(true);
  await wrapper.get('[data-testid="sidebar-reset-filters-button"]').trigger("click");
  expect(resetFilters).toHaveBeenLastCalledWith({ page: 0, pageSize: 0, millesime: 2026, myApplications: true });
});
