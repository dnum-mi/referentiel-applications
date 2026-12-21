import { defineComponent, nextTick, ref } from "vue";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { routeNames } from "@/router/route-names";
import SearchHeader from "./SearchHeader.vue";

const mobile = ref(false);
const access = ref("lecteur");
const push = vi.fn();
const searchApplications = vi.fn();
vi.mock("vue-router", () => ({ useRoute: () => ({ name: routeNames.SEARCHAPP }), useRouter: () => ({ push }) }));
vi.mock("@/composables/use-application-search", () => ({
  useApplicationSearch: () => ({ searchApplications, filters: ref({ q: "gestion", page: 0 }), filtersToQuery: vi.fn() }),
}));
vi.mock("@/composables/use-search-access-context", () => ({ useSearchAccessContext: () => access }));
vi.mock("@vueuse/core", async (original) => ({ ...(await original<typeof import("@vueuse/core")>()), useMediaQuery: () => mobile }));

const clear = vi.fn();
const Autocomplete = defineComponent({
  props: {
    id: String,
    displayLabel: { type: Function, required: true },
    onChange: { type: Function, required: true },
    search: { type: Function, required: true },
  },
  methods: {
    clear,
    focus() {
      (this.$refs.entry as HTMLElement).focus();
    },
  },
  template:
    '<div><input id="app-search" name="q" ref="entry"/><slot name="suggestion" :item="{label:\'Nom long\',shortName:\'Sigle\'}"/></div>',
});

function openSearch(isMobile = false) {
  mobile.value = isMobile;
  return mount(SearchHeader, { attachTo: document.body, global: { stubs: { AccessibleAutocomplete: Autocomplete } } });
}

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.clearAllMocks();
  access.value = "lecteur";
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});
afterEach(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

it("applique les attributs de la liste de suggestions dès que le champ est rendu", async () => {
  mobile.value = false;
  const ready = ref(false);
  const DsfrSearchBar = {
    setup: () => ({ ready }),
    template: '<form><input v-if="ready" /></form>',
  };
  const wrapper = mount(SearchHeader, { global: { stubs: { DsfrSearchBar } } });
  expect(wrapper.get("form").attributes("role")).toBeUndefined();
  expect(wrapper.find("input").exists()).toBe(false);
  ready.value = true;
  await nextTick();
  const input = wrapper.get("input");
  expect(input.attributes("role")).toBe("combobox");
  expect(input.attributes("aria-expanded")).toBe("false");
  expect(input.attributes("aria-describedby")).toContain("app-search-mode");
});

it.each([true, false])("ne bloque que la pression sur le bouton de recherche mobile (mobile %s)", async (isMobile) => {
  mobile.value = isMobile;
  const wrapper = mount(SearchHeader, { attachTo: document.body });
  if (isMobile) {
    await wrapper.get("[data-testid=open-search-btn]").trigger("click");
    await nextTick();
  }
  const inputPress = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  wrapper.get("form input").element.dispatchEvent(inputPress);
  expect(inputPress.defaultPrevented).toBe(false);
  const buttonPress = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  wrapper.get("form button").element.dispatchEvent(buttonPress);
  expect(buttonPress.defaultPrevented).toBe(isMobile);
});

it("ouvre le dialogue mobile, boucle le focus et le rend à la loupe avec Échap", async () => {
  const wrapper = openSearch(true);
  const loupe = wrapper.get("[data-testid=open-search-btn]");
  await loupe.trigger("click");
  await nextTick();
  const dialog = wrapper.get("dialog");
  const input = wrapper.get("input");
  const close = wrapper.get("[data-testid=close-search-btn]");
  expect(dialog.element.open).toBe(true);
  expect(input.element).toHaveFocus();
  await input.trigger("keydown", { key: "a" });
  await input.trigger("keydown", { key: "Tab" });
  expect(input.element).toHaveFocus();
  await input.trigger("keydown", { key: "Tab", shiftKey: true });
  expect(close.element).toHaveFocus();
  await close.trigger("keydown", { key: "Tab", shiftKey: true });
  await close.trigger("keydown", { key: "Tab" });
  expect(input.element).toHaveFocus();
  input.element.remove();
  await close.trigger("keydown", { key: "Tab" });
  await close.trigger("keydown", { key: "Escape" });
  await nextTick();
  expect(wrapper.find("dialog").exists()).toBe(false);
  expect(loupe.element).toHaveFocus();
});

it("gère le raccourci de recherche, le redimensionnement et la fermeture native", async () => {
  const wrapper = openSearch();
  await wrapper.trigger("focus");
  expect(wrapper.get("input").element).toHaveFocus();
  await wrapper.get("input").trigger("keydown", { key: "Escape" });
  mobile.value = true;
  await nextTick();
  expect(wrapper.find("input").exists()).toBe(false);
  await wrapper.trigger("focus");
  await flushPromises();
  const dialog = wrapper.get("dialog");
  expect(dialog.element.open).toBe(true);
  mobile.value = false;
  await flushPromises();
  expect(dialog.element.open).toBe(false);
  expect(wrapper.find("input").exists()).toBe(true);
  mobile.value = true;
  await nextTick();
  await wrapper.get("button").trigger("click");
  await nextTick();
  wrapper.get("dialog").element.close();
  await wrapper.get("dialog").trigger("cancel");
  expect(wrapper.find("dialog").exists()).toBe(false);
});

it("ignore une ouverture annulée avant le rendu", async () => {
  const wrapper = openSearch(true);
  const opening = wrapper.get("button").trigger("click");
  wrapper.unmount();
  await opening;
  await flushPromises();
  expect(document.querySelector("dialog")).toBeNull();
});

it("recherche le préfixe et distingue les applications sans sigle, les absences de saisie et les échecs", async () => {
  const wrapper = openSearch();
  const { displayLabel, search, onChange } = wrapper.getComponent(Autocomplete).props();
  expect(wrapper.text()).toContain("Nom long (Sigle)");
  expect(displayLabel(null)).toBe("");
  expect(displayLabel({})).toBe("");
  expect(displayLabel({ shortName: "Sigle" })).toBe("Sigle");
  expect(displayLabel({ label: "Libellé", shortName: "ABC" })).toBe("Libellé");
  await onChange(null);
  await onChange({ label: "Sans id" });
  expect(push).not.toHaveBeenCalled();
  expect(await search("  ")).toEqual([]);
  expect(searchApplications).not.toHaveBeenCalled();
  await expect(search(" test ")).rejects.toThrow("momentanément indisponible");
  expect(searchApplications).toHaveBeenLastCalledWith({ qPrefix: "test", sortBy: "relevance", page: 0, pageSize: 8 }, false, false);
  searchApplications.mockResolvedValueOnce({ results: [{ id: 2, label: "Exemple", shortName: "EX" }] });
  expect(await search("Ex")).toEqual([{ id: 2, label: "Exemple", shortName: "EX" }]);
});

it("rétablit la recherche du catalogue après changement des droits", async () => {
  const wrapper = openSearch();
  push.mockRejectedValueOnce(new Error("route"));
  await wrapper.getComponent(Autocomplete).props("onChange")({ id: 42 });
  expect(wrapper.get('[role="alert"]').text()).toContain("Impossible d’ouvrir");
  access.value = "autre";
  await nextTick();
  expect(clear).toHaveBeenCalledExactlyOnceWith("gestion");
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
});

it.each([true, false])("conserve la saisie après erreur puis ouvre la sélection (mobile %s)", async (isMobile) => {
  const wrapper = openSearch(isMobile);
  if (isMobile) await wrapper.get("button").trigger("click");
  await flushPromises();
  const { onChange } = wrapper.getComponent(Autocomplete).props();
  push.mockRejectedValueOnce(new Error("route"));
  await onChange({ id: 42 });
  expect(wrapper.findAll('[role="alert"]')).toHaveLength(1);
  expect(wrapper.get('[role="alert"]').text()).toContain("Impossible d’ouvrir");
  expect(clear).not.toHaveBeenCalled();
  await onChange({ id: 42 });
  await flushPromises();
  expect(push).toHaveBeenLastCalledWith({ name: "application", params: { id: 42 } });
  expect(clear).toHaveBeenCalledOnce();
  expect(wrapper.find("dialog").exists()).toBe(false);
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
});
