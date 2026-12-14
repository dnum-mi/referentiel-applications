import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, reactive } from "vue";
import AdminQualityCampaignsTab from "./AdminQualityCampaignsTab.vue";

const sent = {
  id: "1",
  name: "Bilan",
  targetCount: 8,
  sponsorEmails: ["contact@example.test"],
  sentAt: "2026-03-05",
  startDate: "2026-03-01",
  status: "done",
  averageIqAtStart: 53.4,
  averageIqCurrent: 70.8,
};
const draft = { id: "2", name: "Projet", targetCount: 12, sponsorEmails: [], status: "scheduled" };
const store = reactive({ campaigns: [sent, draft], total: 2, isLoading: false, fetchCampaigns: vi.fn() });
vi.mock("@/stores/qualityCampaignStore", () => ({ useQualityCampaignStore: () => store }));
enableAutoUnmount(afterEach);
const Table = defineComponent({
  props: { items: Array, sortField: String, sortOrder: Number, first: Number },
  emits: ["sort", "page"],
  template:
    '<div><div v-for="row in items">{{row.name}} {{row.status}} {{row.startDate}} {{row.endDate}} {{row.impact}}<slot v-for="(_,name) in $slots" :name="name" :data="row"/></div></div>',
});
function render() {
  return mount(AdminQualityCampaignsTab, {
    global: {
      stubs: {
        RefAppTable: Table,
        QualityCampaignActions: true,
        RouterLink: { props: ["to"], template: '<a :href="to.params.id"><slot/></a>' },
        DsfrButton: { props: ["label"], template: "<button>{{label}}</button>" },
        DsfrModal: { props: ["opened", "title"], template: '<div v-if="opened" role="dialog">{{title}}<slot/><slot name="footer"/></div>' },
        DsfrButtonGroup: { template: "<div><slot/></div>" },
      },
    },
  });
}
beforeEach(() => {
  store.fetchCampaigns.mockReset();
  store.campaigns = [sent, draft];
  store.isLoading = false;
});

it("distingue les cibles figées et dynamiques, arrondit les IQ et présente les sponsors", async () => {
  const wrapper = render();
  await flushPromises();
  expect(wrapper.text()).toContain("Bilan Terminée 01/03/2026 — 53 → 71");
  expect(wrapper.text()).toContain("Projet Planifiée — — — → —");
  expect(wrapper.get("a").text()).toContain("8 — Cibles figées");
  expect(wrapper.text()).toContain("12 — Aperçu dynamique");
  expect(wrapper.findAll("button")).toHaveLength(1);
  await wrapper.get("button").trigger("click");
  expect(wrapper.get('[role="dialog"]').text()).toContain("contact@example.test");
  await wrapper.get('[role="dialog"] button').trigger("click");
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
});

it("annonce les erreurs puis recharge, pagine et change le sens du tri", async () => {
  store.campaigns = [];
  store.isLoading = true;
  store.fetchCampaigns.mockRejectedValueOnce(new Error("réseau"));
  const wrapper = render();
  expect(wrapper.text()).toContain("Chargement");
  await flushPromises();
  expect(store.fetchCampaigns).toHaveBeenLastCalledWith(0, 15, undefined, "desc");
  expect(wrapper.get('[role="alert"]').text()).toContain("Erreur");
  store.isLoading = false;
  await flushPromises();
  const table = wrapper.getComponent(Table);
  table.vm.$emit("page", { page: 2, rows: 30 });
  await flushPromises();
  expect(table.props("first")).toBe(60);
  expect(store.fetchCampaigns).toHaveBeenLastCalledWith(2, 30, undefined, "desc");
  table.vm.$emit("sort", { sortField: "name", sortOrder: 1 });
  await flushPromises();
  expect(store.fetchCampaigns).toHaveBeenLastCalledWith(0, 30, "name", "asc");
  expect(table.props("sortOrder")).toBe(1);
  expect(wrapper.get('[role="alert"]').text()).toBe("");
});
