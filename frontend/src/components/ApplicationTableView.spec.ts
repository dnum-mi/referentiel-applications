import { enableAutoUnmount, mount, RouterLinkStub } from "@vue/test-utils";
import { defineComponent, ref, h } from "vue";
import ApplicationTableView from "./ApplicationTableView.vue";
import ApplicationCardView from "./ApplicationCardView.vue";

enableAutoUnmount(afterEach);
const setFilter = vi.fn();
const setColumnWidth = vi.fn();
const filters = ref<Record<string, string>>({});
const page = ref(1);
const pageSize = ref(15);
const empty = { id: "empty", label: "", hostings: [], tags: [], actors: [] };
const results = ref([
  empty,
  {
    ...empty,
    id: "unknown",
    hostings: [{ hostingOption: null }],
    currentStatus: { status: "inconnu" },
    compliance: { homologation_status: "autre" },
  },
  {
    id: "one",
    label: "Annuaire",
    logo: "/annuaire.svg",
    quality: 0,
    priorityRestart: "R0",
    tags: [{ name: "Produit" }],
    actors: [
      { actorType: { code: "MOA" }, organization: { sigle: "SG" }, email: "sg@example.org" },
      { actorType: { code: "MOE" }, organization: { path: "DNUM" } },
      { actorType: { code: "RSSI" }, firstname: "Alice", lastname: "Martin" },
      { actorType: { code: "HEB" }, email: "heb@example.org" },
      { actorType: { code: "HEB" }, organization: {} },
      { actorType: null },
    ],
    hostings: [{ hostingOption: { site: "Paris", provider: "Cloud", platform: "P" } }],
    businessDivisions: [{ label: "Opérations" }],
    compliance: {
      dima_duration_hours: 12,
      pdma_duration_hours: 0,
      dsfr_implemented: false,
      rgpd_has_aipd: true,
      dima_recovery_plan: true,
      homologation_status: "homologuee",
      homologation_date_end: "2026-03-20",
    },
    currentStatus: { status: "in_production" },
    rgaaScorePercentage: 80,
    technicalDebtInfo: { technicalMaturity: 1, businessMaturity: 2, costContainment: 3 },
  },
]);
vi.mock("@/composables/use-application-search", () => ({
  useApplicationSearch: () => ({ filters, results, total: ref(50), page, pageSize, setFilter, isLoading: ref(false) }),
}));
vi.mock("@/composables/use-column-preferences", () => ({ useColumnPreferences: () => ({ tableColumns: [], setColumnWidth }) }));
const table = defineComponent({
  name: "RefAppTable",
  props: { first: Number, items: { type: Array, required: true }, sortField: String, sortOrder: Number },
  emits: ["page", "sort", "column-resize"],
  setup(props, { slots }) {
    return () =>
      h(
        "div",
        props.items.flatMap((data) => Object.values(slots).map((render) => render?.({ data }))),
      );
  },
});
it("formate les acteurs, les conformités, la dette et les colonnes optionnelles", () => {
  const w = mount(ApplicationTableView, {
    global: {
      stubs: { RefAppTable: table, RouterLink: RouterLinkStub, DsfrBadge: { props: ["label"], template: "<span>{{label}}</span>" } },
    },
  });
  const rows = w.getComponent(table).props("items");
  expect(rows[0]).toMatchObject({
    dimaDisplay: "",
    qualityDisplay: "",
    moaDisplay: "",
    dsfrDisplay: "",
    businessDivisionDisplay: "",
    statusDisplay: "",
    homologationDisplay: "",
  });
  expect(rows[1]).toMatchObject({
    hostingDisplay: "",
    hostingPlatformDisplay: "",
    hostingProviderDisplay: "",
    statusDisplay: "inconnu",
    homologationDisplay: "autre",
  });
  expect(rows[2]).toMatchObject({
    qualityDisplay: "0%",
    rgaaDisplay: "80%",
    moaDisplay: "SG (sg@example.org)",
    moeDisplay: "DNUM",
    rsimmDisplay: "Alice Martin",
    hostingManagerDisplay: "heb@example.org\nActeur sans nom",
    hostingDisplay: "Paris",
    hostingProviderDisplay: "Cloud",
    hostingPlatformDisplay: "P",
    dimaDisplay: "12h",
    pdmaDisplay: "0h",
    dsfrDisplay: "Non",
    rgpdDisplay: "Oui",
    homologationDisplay: "Homologuée",
    technicalMaturity: 1,
    businessMaturity: 2,
    costContainment: 3,
  });
  for (const text of ["R0", "Produit", "Opérations", "Alice Martin", "12h", "0h", "80%", "Homologuée"]) expect(w.text()).toContain(text);
  expect(w.findAllComponents(RouterLinkStub).at(-1)?.props("to")).toEqual({ name: "application", params: { id: "one" } });
});
it("suit le tri de la route puis transmet page, tri et largeur", async () => {
  const w = mount(ApplicationTableView, { global: { stubs: { RefAppTable: table, RouterLink: RouterLinkStub, DsfrBadge: true } } });
  const t = w.getComponent(table);
  expect(t.props()).toMatchObject({ first: 15, sortField: "label", sortOrder: 1 });
  filters.value = { sortBy: "quality", order: "desc" };
  await w.vm.$nextTick();
  expect(t.props()).toMatchObject({ sortField: "quality", sortOrder: -1 });
  t.vm.$emit("sort", { sortField: "quality", sortOrder: -1 });
  t.vm.$emit("sort", {});
  t.vm.$emit("page", { page: 3, rows: 30 });
  t.vm.$emit("column-resize", { field: "label", width: "50px" });
  expect(setFilter.mock.calls).toEqual([
    [{ sortBy: "quality", order: "desc", page: 0 }],
    [{ sortBy: "label", order: "asc", page: 0 }],
    [{ page: 3, pageSize: 30 }],
  ]);
  expect(setColumnWidth).toHaveBeenCalledWith("label", "50px");
});
it("fournit les liens, images et valeurs de repli des cartes et propage leur pagination", () => {
  const w = mount(ApplicationCardView, {
    global: {
      stubs: { DsfrCard: { name: "DsfrCard", props: ["title", "imgSrc", "link"], template: "<article/>" }, PaginationFooter: true },
    },
  });
  const cards = w.findAllComponents({ name: "DsfrCard" });
  expect(cards[0].props()).toMatchObject({ title: "Application", imgSrc: "" });
  expect(cards[2].props()).toMatchObject({
    title: "Annuaire",
    imgSrc: "/annuaire.svg",
    link: { name: "application", params: { id: "one" } },
  });
  const pagination = w.getComponent({ name: "PaginationFooter" });
  pagination.vm.$emit("update:limit", 30);
  pagination.vm.$emit("update:page", 4);
  expect([pageSize.value, page.value]).toEqual([30, 4]);
});
