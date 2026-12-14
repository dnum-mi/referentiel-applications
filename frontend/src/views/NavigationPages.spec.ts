import HomePage from "./HomePage.vue";
import { enableAutoUnmount, mount, RouterLinkStub } from "@vue/test-utils";
import CreateApplicationPage from "./CreateApplicationPage.vue";
import ReportsPage from "./ReportsPage.vue";
import NotFoundPage from "./NotFoundPage.vue";
import ErrorPage from "./ErrorPage.vue";
import QualityPage from "./QualityPage.vue";
import { routeNames } from "@/router/route-names";

const push = vi.hoisted(() => vi.fn());
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/form/ApplicationForm.vue", () => ({
  default: {
    name: "ApplicationForm",
    props: ["mode", "initialData"],
    emits: ["success", "cancel"],
    template: "<form/>",
  },
}));
vi.mock("@/components/Report/ReportsTab.vue", () => ({
  default: {
    name: "ReportsTab",
    props: ["isActive", "allReport"],
    template: "<section/>",
  },
}));
vi.mock("@/components/stats/ApplicationsChart.vue", () => ({ default: { template: "<article/>" } }));
vi.mock("@/components/stats/ApplicationsIqChart.vue", () => ({ default: { template: "<article/>" } }));
vi.mock("@/components/stats/GlobalStats.vue", () => ({ default: { template: "<article/>" } }));
vi.mock("@/components/stats/IqChart.vue", () => ({ default: { template: "<article/>" } }));

enableAutoUnmount(afterEach);
beforeEach(() => {
  push.mockReset();
});

it("propose une fiche vierge et dirige vers la nouvelle application", () => {
  const wrapper = mount(CreateApplicationPage);
  const form = wrapper.getComponent({ name: "ApplicationForm" });
  expect(form.props("mode")).toBe("create");
  expect(form.props("initialData")).toMatchObject({ label: "", status: { status: "to_validate" }, tags: [] });
  form.vm.$emit("success", { id: "fiche" });
  expect(push).toHaveBeenCalledExactlyOnceWith({ name: routeNames.PROFILEAPP, params: { id: "fiche" }, query: { justCreated: "true" } });
});
it("revient au catalogue en cas d'annulation", () => {
  const wrapper = mount(CreateApplicationPage);
  wrapper.getComponent({ name: "ApplicationForm" }).vm.$emit("cancel");
  expect(push).toHaveBeenCalledExactlyOnceWith({ name: routeNames.SEARCHAPP });
});

it("n'active que la liste des signalements correspondant à l'onglet sélectionné", async () => {
  const wrapper = mount(ReportsPage, {
    global: {
      stubs: {
        DsfrTabs: { name: "DsfrTabs", template: "<div><slot/></div>", emits: ["update:modelValue"] },
        DsfrTabContent: { template: "<section><slot/></section>" },
      },
    },
  });
  const active = () =>
    wrapper
      .findAllComponents({ name: "ReportsTab" })
      .filter((tab) => tab.props("isActive"))
      .map((tab) => tab.props("allReport"));
  expect(active()).toEqual([false]);
  wrapper.getComponent({ name: "DsfrTabs" }).vm.$emit("update:modelValue", 1);
  await wrapper.vm.$nextTick();
  expect(active()).toEqual([true]);
});

it("présente les indicateurs globaux, les deux distributions et la tendance IQ", () => {
  const wrapper = mount(QualityPage);
  expect(wrapper.get("h1").text()).toBe("Qualité générale");
  expect(wrapper.findAll("article").map((item) => item.attributes("data-testid"))).toEqual([
    "quality-global-stats",
    "quality-iq-chart",
    "quality-applications-chart",
    "quality-iq-trend-chart",
  ]);
});

it("offre un retour à l'accueil dans chaque écran d'erreur", () => {
  const global = {
    stubs: {
      DsfrErrorPage: { name: "DsfrErrorPage", props: ["subtitle", "buttons"], template: "<div>{{subtitle}}<slot/></div>" },
      RouterLink: RouterLinkStub,
    },
  };
  const missing = mount(NotFoundPage, { global });
  expect(missing.text()).toContain("404");
  expect(missing.getComponent(RouterLinkStub).props("to")).toEqual({ name: routeNames.ACCUEIL });
  const error = mount(ErrorPage, { global });
  expect(error.getComponent({ name: "DsfrErrorPage" }).props("buttons")).toEqual([{ name: "/", label: "Page d'accueil" }]);
});

it("présente les objectifs du référentiel sous un titre unique, sans redondance des illustrations", () => {
  const wrapper = mount(HomePage);
  expect(wrapper.findAll("h1")).toHaveLength(1);
  expect(wrapper.get("h1").text()).toBe("Le référentiel des applications");
  expect(wrapper.get("h2").text()).toBe("Objectifs du référentiel");
  expect(wrapper.findAll("h3").map((title) => title.text())).toContain("Centralisation");
  expect(wrapper.findAll("img").every((img) => img.attributes("alt") === "")).toBe(true);
});
