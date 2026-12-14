import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import AdminMditCampaignsTab from "./AdminMditCampaignsTab.vue";

const list = vi.hoisted(() => vi.fn());
vi.mock("@/api", () => ({ default: { mditCampaignControllerFindAll: list } }));
enableAutoUnmount(afterEach);
beforeEach(() => list.mockReset());

const Table = defineComponent({
  props: { first: Number, rows: Number, items: Array, loading: Boolean, totalRecords: Number },
  emits: ["page"],
  template:
    '<section><div v-for="row in items">{{row.year}} {{row.label}} {{row.isActive}}<slot name="body-actions" :data="row"/></div></section>',
});
function render() {
  const wrapper = mount(AdminMditCampaignsTab, {
    global: { stubs: { RefAppTable: Table, MditCampaignActions: true } },
  });
  return { wrapper, table: () => wrapper.getComponent(Table) };
}

function result(year: number, label?: string) {
  return { response: { ok: true }, data: { results: [{ year, label, isActive: year === 2026 }], total: 45 } };
}

describe("Campagnes dette IT", () => {
  it("garde les dernières lignes et restaure le curseur et la taille après une erreur HTTP", async () => {
    list.mockResolvedValueOnce(result(2026, "Active")).mockResolvedValueOnce({ response: { ok: false, status: 500 } });
    const { wrapper, table } = render();
    await flushPromises();
    const element = table().element;
    expect(table().text()).toContain("2026 Active Oui");
    table().vm.$emit("page", { page: 1, rows: 20 });
    await flushPromises();
    expect(list).toHaveBeenLastCalledWith({ query: { page: 1, pageSize: 20 } });
    expect(table().element).toBe(element);
    expect(table().props()).toMatchObject({ first: 0, rows: 15, loading: false, totalRecords: 45 });
    expect(table().text()).toContain("2026 Active Oui");
    expect(wrapper.get('[role="alert"]').text()).toMatch(/Erreur/);
  });

  it("empêche une réponse tardive de rétablir les lignes de la page précédente", async () => {
    const late = Promise.withResolvers<ReturnType<typeof result>>();
    list.mockResolvedValueOnce(result(2026)).mockReturnValueOnce(late.promise).mockResolvedValueOnce(result(2024));
    const { table } = render();
    await flushPromises();
    table().vm.$emit("page", { page: 1, rows: 15 });
    table().vm.$emit("page", { page: 2, rows: 15 });
    await flushPromises();
    expect(table().text()).toContain("2024 — Non");
    late.resolve(result(2025));
    await flushPromises();
    expect(table().text()).toContain("2024 — Non");
    expect(table().props("first")).toBe(30);
  });

  it("permet de relancer après un incident réseau ou une réponse sans données", async () => {
    list
      .mockRejectedValueOnce(new Error("réseau"))
      .mockResolvedValueOnce({ response: { ok: true } })
      .mockResolvedValueOnce(result(2026));
    const { wrapper, table } = render();
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toMatch(/Erreur/);
    await wrapper.get("button").trigger("click");
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toMatch(/Erreur/);
    await wrapper.get("button").trigger("click");
    await flushPromises();
    expect(table().text()).toContain("2026");
    expect(wrapper.get('[role="alert"]').text()).toBe("");
  });
});
