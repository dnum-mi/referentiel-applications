import { enableAutoUnmount, mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import TagSearchSelect from "./TagSearchSelect.vue";

enableAutoUnmount(afterEach);

function renderSelection() {
  return mount(
    defineComponent({
      setup() {
        const tags = ref(["Alpha", "Beta", "Gamma"]);
        return () =>
          h("div", [
            h(TagSearchSelect, {
              tags: tags.value,
              "onUpdate:tags": (value) => {
                tags.value = value;
              },
            }),
            h("button", { id: "outside-selection" }, "Continuer"),
          ]);
      },
    }),
    { attachTo: document.body, global: { stubs: { VIcon: true } } },
  );
}

describe("TagSearchSelect — retrait au clavier", () => {
  it("garde un point de reprise dans la sélection puis dans la recherche", async () => {
    const wrapper = renderSelection();
    for (const [removed, next] of [
      ["Beta", "Gamma"],
      ["Gamma", "Alpha"],
      ["Alpha", null],
    ] as const) {
      const button = wrapper.get<HTMLButtonElement>(`[aria-label="Retirer le tag : ${removed}"]`);
      button.element.focus();
      await button.trigger("click");
      expect(wrapper.find(`[aria-label="Retirer le tag : ${removed}"]`).exists()).toBe(false);
      expect(wrapper.get(next ? `[aria-label="Retirer le tag : ${next}"]` : '[role="combobox"]').element).toHaveFocus();
    }
  });
  it("respecte un déplacement volontaire du focus pendant la mise à jour du parent", async () => {
    const wrapper = renderSelection();
    const button = wrapper.get<HTMLButtonElement>('[aria-label="Retirer le tag : Alpha"]');
    button.element.focus();
    const update = button.trigger("click");
    const outside = wrapper.get<HTMLButtonElement>("#outside-selection");
    outside.element.focus();
    await update;
    expect(outside.element).toHaveFocus();
    expect(wrapper.find('[aria-label="Retirer le tag : Alpha"]').exists()).toBe(false);
  });
});

const findTags = vi.hoisted(() => vi.fn());
vi.mock("@/api", () => ({ default: { tagsControllerFindAll: findTags } }));

it("recherche des tags, affiche leur nom et évite de les ajouter deux fois", async () => {
  const wrapper = renderSelection();
  const search = wrapper.getComponent({ name: "AccessibleAutocomplete" }).props();
  const result = { id: "4", name: "Delta" };
  findTags.mockResolvedValueOnce({ response: { ok: true }, data: { results: [result] } });
  expect(await search.search("  Del  ")).toEqual([result]);
  expect(findTags).toHaveBeenCalledWith({ query: { page: 0, pageSize: 10, name: "Del" } });
  expect(search.displayLabel(result)).toBe("Delta");
  search.onChange({ id: "1", name: "Alpha" });
  search.onChange(result);
  expect(wrapper.getComponent(TagSearchSelect).emitted("update:tags")).toEqual([[["Alpha", "Beta", "Gamma", "Delta"]]]);
});

it.each([{ response: { ok: false } }, { response: { ok: true } }])("signale un résultat de recherche inexploitable", async (response) => {
  const wrapper = renderSelection();
  findTags.mockResolvedValueOnce(response);
  const search = wrapper.getComponent({ name: "AccessibleAutocomplete" }).props("search");
  await expect(search("ABC")).rejects.toThrow("Failed to fetch tags");
  expect(wrapper.getComponent(TagSearchSelect).emitted("update:tags")).toBeUndefined();
});

it("associe l’aide au groupe et à la recherche", () => {
  const wrapper = mount(TagSearchSelect, {
    props: { tooltipContent: "Limitée à dix propositions" },
    global: { stubs: { DsfrTooltip: true } },
  });
  const id = wrapper.get("fieldset").attributes("aria-describedby");
  expect(wrapper.getComponent({ name: "DsfrTooltip" }).attributes("id")).toBe(id);
  expect(wrapper.getComponent({ name: "AccessibleAutocomplete" }).props("descriptionId")).toBe(id);
});
