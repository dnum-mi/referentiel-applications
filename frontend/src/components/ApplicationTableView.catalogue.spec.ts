import { enableAutoUnmount, mount, RouterLinkStub } from "@vue/test-utils";
import { nextTick, ref } from "vue";
import ApplicationTableView from "./ApplicationTableView.vue";

const filters = ref({ q: "Atlas" });
const description = "Atlas ".padEnd(150, "a");
const results = ref(
  [description, description + "b", null].map((text, index) => ({
    id: String(index),
    label: `Atlas ${index}`,
    description: text,
    hostings: [],
    tags: [],
    actors: [],
  })),
);
vi.mock("@/composables/use-application-search", () => ({
  useApplicationSearch: () => ({
    filters,
    results,
    page: ref(0),
    pageSize: ref(15),
    total: ref(results.value.length),
    isLoading: ref(false),
    setFilter: vi.fn(),
  }),
}));
vi.mock("@/composables/use-column-preferences", () => ({ useColumnPreferences: () => ({ tableColumns: [], setColumnWidth: vi.fn() }) }));

enableAutoUnmount(afterEach);

it("affiche un extrait de 150 caractères sous le lien de la fiche uniquement en recherche intégrale", async () => {
  const table = mount(ApplicationTableView, {
    global: {
      stubs: {
        RouterLink: RouterLinkStub,
        RefAppTable: {
          props: ["items"],
          template:
            '<table><tbody><tr v-for="data in items" :key="data.id"><td><slot name="body-label" :data="data" /></td></tr></tbody></table>',
        },
      },
    },
  });
  const cells = table.findAll("td");
  expect(cells).toHaveLength(3);
  expect(cells[0].get("div").text()).toBe(description);
  expect(cells[1].get("div").text()).toBe(description + "…");
  expect(cells[2].find("div").exists()).toBe(false);
  const link = cells[1].getComponent(RouterLinkStub);
  expect(link.text()).toBe("Atlas 1");
  expect(link.props("to")).toEqual({ name: "application", params: { id: "1" } });

  filters.value.q = "";
  await nextTick();
  expect(table.findAll("td div")).toHaveLength(0);
  expect(table.findAllComponents(RouterLinkStub)).toHaveLength(3);
});
