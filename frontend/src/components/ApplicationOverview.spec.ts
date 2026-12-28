import { enableAutoUnmount, mount, flushPromises } from "@vue/test-utils";
import { reactive, ref } from "vue";
import type { ApplicationWithPerms } from "@/models/Application";
import ApplicationOverview from "./ApplicationOverview.vue";

enableAutoUnmount(afterEach);
const route = reactive({ params: { id: "app", tab: undefined as string | string[] | undefined } });
const replace = vi.fn();
const mobile = ref(false);
const hasPermissions = vi.fn();
vi.mock("@/router", () => ({ default: {} }));
vi.mock("@/services/authentication", () => ({ default: {} }));
vi.mock("vue-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-router")>()),
  useRoute: () => route,
  useRouter: () => ({ replace }),
}));
vi.mock("@vueuse/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@vueuse/core")>()),
  useMediaQuery: () => mobile,
}));
vi.mock("@/stores/userStore", () => ({ useUserStore: () => ({ hasPermissions }) }));
const tabs = { props: ["modelValue", "tabTitles"], emits: ["update:modelValue"], template: "<section><slot/></section>" };
const panel = { template: "<section><slot/></section>" };
function render(quality: number | null = 50) {
  return mount(ApplicationOverview, {
    shallow: true,
    props: { application: { id: "app", quality, myPerms: new Set() } as ApplicationWithPerms },
    global: {
      stubs: {
        DsfrTabs: { ...tabs, name: "DsfrTabs" },
        DsfrTabContent: panel,
        DsfrAccordionsGroup: { ...tabs, name: "DsfrAccordionsGroup" },
        DsfrAccordion: panel,
        KeepAlive: false,
      },
    },
  });
}
beforeEach(() => {
  mobile.value = false;
  hasPermissions.mockReturnValue(true);
  route.params.tab = undefined;
  replace.mockReset();
});
it("lit l’URL, garde l’onglet demandé et synchronise la fiche mise à jour", async () => {
  route.params.tab = ["tab-links"];
  const w = render();
  await flushPromises();
  const t = w.getComponent({ name: "DsfrTabs" });
  expect(t.props("modelValue")).toBe(1);
  const links = w.getComponent({ name: "LinksTab" });
  links.vm.$emit("update:application");
  expect(w.emitted("update:application")).toHaveLength(1);
  await w.setProps({ application: { id: "app", quality: 95, myPerms: new Set() } as ApplicationWithPerms });
  expect(links.props("application")).toMatchObject({ quality: 95 });
  t.vm.$emit("update:modelValue", 0);
  await flushPromises();
  expect(replace).toHaveBeenLastCalledWith(expect.objectContaining({ params: { id: "app", tab: "tab-infos" } }));
  for (const value of ["tab-links", ["tab-links"], "inconnu", undefined]) {
    route.params.tab = value;
    await flushPromises();
    expect(t.props("modelValue")).toBe(1);
  }
  replace.mockClear();
  t.vm.$emit("update:modelValue", -1);
  await flushPromises();
  await w.setProps({ application: { id: "app", quality: null, myPerms: new Set() } as ApplicationWithPerms });
  expect(t.props("modelValue")).toBe(-1);
  expect(replace).not.toHaveBeenCalled();
});
it("conserve l’onglet actif lors du recalcul des droits et ferme les onglets devenus interdits", async () => {
  route.params.tab = "tab-actors";
  const w = render();
  const t = w.getComponent({ name: "DsfrTabs" });
  expect(t.props("modelValue")).toBe(3);
  hasPermissions.mockImplementation((needed: string[], granted: string[]) => !needed.length || needed.some((p) => granted.includes(p)));
  await w.setProps({ application: { id: "app", quality: null, myPerms: new Set(["AppRead", "ActorRead"]) } as ApplicationWithPerms });
  expect(t.props("modelValue")).toBe(1);
  expect(w.findComponent({ name: "ActorTab" }).exists()).toBe(true);
  await w.setProps({ application: { id: "app", quality: null, myPerms: new Set(["AppRead"]) } as ApplicationWithPerms });
  expect(t.props("modelValue")).toBe(0);
  expect(t.props("tabTitles")).not.toContainEqual(expect.objectContaining({ tabId: "tab-actors" }));
  expect(replace).toHaveBeenLastCalledWith(expect.objectContaining({ params: { id: "app", tab: "tab-infos" } }));
});

it("ignore les onglets invisibles sans indice et les valeurs inconnues", () => {
  route.params.tab = "tab-quality";
  const t = render(null).getComponent({ name: "DsfrTabs" });
  expect(t.props("modelValue")).toBe(0);
  expect(t.props("tabTitles")).not.toContainEqual(expect.objectContaining({ tabId: "tab-quality" }));
});
it("supporte un compte sans onglet consultable", () => {
  hasPermissions.mockReturnValue(false);
  const w = render();
  expect(w.getComponent({ name: "DsfrTabs" }).props("tabTitles")).toEqual([]);
});
it("n’instancie le réseau mobile que lorsque l’accordéon est ouvert", async () => {
  mobile.value = true;
  route.params.tab = "tab-infos";
  const w = render();
  const group = w.getComponent({ name: "DsfrAccordionsGroup" });
  expect(w.findComponent({ name: "Relationships" }).exists()).toBe(false);
  group.vm.$emit("update:modelValue", 5);
  await flushPromises();
  const network = w.getComponent({ name: "Relationships" });
  expect(network.props("isMobile")).toBe(true);
  network.vm.$emit("update:application");
  expect(w.emitted("update:application")).toHaveLength(1);
});
