import { enableAutoUnmount, mount, RouterLinkStub } from "@vue/test-utils";
import { reactive, defineComponent, nextTick } from "vue";
import type { ApplicationWithPerms } from "@/models/Application";
import ApplicationMetadatasTab from "./ApplicationMetadatasTab.vue";
enableAutoUnmount(afterEach);
const fetchMetadatasByApplication = vi.fn();
const store = reactive({ isLoading: true, metadatas: undefined as object[] | undefined, total: 2, fetchMetadatasByApplication });
vi.mock("@/stores/metadataStore", () => ({ useMetadataStore: () => store }));
vi.mock("vue-router", () => ({ useRoute: () => ({ fullPath: "/applications/app" }) }));
const table = defineComponent({
  name: "RefAppTable",
  props: { items: Array, first: Number, rows: Number },
  emits: ["page", "sort"],
  template: '<div><div v-for="data in items" :key="data.Actions.id"><slot name="body-Actions" :data="data"/></div></div>',
});
it("conserve l’auteur réel, l’origine du lien et ne recharge qu’une fois au changement de tri", async () => {
  const w = mount(ApplicationMetadatasTab, {
    props: { application: { id: "app", views: 12 } as ApplicationWithPerms },
    global: { stubs: { AppLoader: true, RefAppTable: table, RouterLink: RouterLinkStub } },
  });
  expect(w.find('[data-testid="modifications-loader"]').exists()).toBe(true);
  expect(fetchMetadatasByApplication).toHaveBeenCalledWith("app", { page: 0, pageSize: 5, sortBy: "createdAt", order: "desc" });
  store.metadatas = [
    { id: "1", description: "Titre\nSuite", createdBy: { email: "A" }, impersonator: { email: "B" }, createdAt: "2026-01-03" },
    { id: "2", createdAt: "2026-02-04" },
  ];
  await nextTick();
  const t = w.getComponent(table);
  expect(t.props("items")).toMatchObject([
    { Titre: "Titre", Auteur: "A (via B)" },
    { Titre: "", Auteur: "Inconnu" },
  ]);
  expect(w.getComponent(RouterLinkStub).props("to")).toEqual({
    name: "metadata-detail",
    params: { id: "1" },
    query: { from: "/applications/app" },
  });
  store.isLoading = false;
  t.vm.$emit("page", { page: 2, rows: 10 });
  await nextTick();
  expect(t.props("first")).toBe(20);
  for (const [field, sortBy] of [
    ["Auteur", "createdBy.email"],
    ["Inconnu", "createdAt"],
    ["", "createdAt"],
  ]) {
    fetchMetadatasByApplication.mockClear();
    t.vm.$emit("sort", { sortField: field, sortOrder: 1 });
    await nextTick();
    expect(fetchMetadatasByApplication).toHaveBeenCalledExactlyOnceWith("app", { page: 0, pageSize: 10, sortBy, order: "asc" });
  }
});
