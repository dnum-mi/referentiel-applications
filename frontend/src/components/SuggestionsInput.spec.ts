import { mount } from "@vue/test-utils";
import { DsfrTag } from "@gouvminint/vue-dsfr";
import { defineComponent, h, nextTick, ref } from "vue";
import SuggestionsInput from "./SuggestionsInput.vue";

const inputStub = {
  props: ["modelValue"],
  emits: ["update:modelValue"],
  template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
};

function renderInput(search: (query: string) => Promise<{ id: string; label: string }[]>) {
  return mount(SuggestionsInput, {
    props: { label: "Application", placeholder: "Rechercher", searchDataFunction: search },
    global: { stubs: { DsfrInput: inputStub, DsfrTag: { props: ["label"], template: "<span>{{ label }}</span>" }, DsfrTooltip: true } },
  });
}

afterEach(() => vi.useRealTimers());

describe("SuggestionsInput", () => {
  it("garde la consigne visible et décrite pendant la saisie, puis recherche au seuil annoncé", async () => {
    vi.useFakeTimers();
    const search = vi.fn(() => Promise.resolve([{ id: "a", label: "Application Alpha" }]));
    const wrapper = renderInput(search);
    await wrapper.setProps({ tooltipContent: "Recherche les applications associées." });
    const input = wrapper.get("input");
    const hint = wrapper.get(".fr-hint-text");
    expect(hint.text()).toBe("Saisissez au moins 3 caractères");
    expect(input.attributes("aria-describedby")?.split(" ")).toEqual([hint.attributes("id"), `${input.attributes("id")}-tooltip`]);
    for (const [query, remaining] of [
      ["a", 2],
      ["ap", 1],
    ] as const) {
      await input.setValue(query);
      await vi.advanceTimersByTimeAsync(300);
      expect(hint.isVisible()).toBe(true);
      expect(wrapper.get("output").text()).toBe(`Saisissez encore ${remaining} caractère${remaining > 1 ? "s" : ""}.`);
      expect(search).not.toHaveBeenCalled();
    }
    await input.setValue("app");
    await vi.advanceTimersByTimeAsync(300);
    expect(search).toHaveBeenCalledExactlyOnceWith("app");
    expect(wrapper.get("output").text()).toContain("1 suggestion disponible");
    expect(hint.isVisible()).toBe(true);
    wrapper.unmount();
  });

  it("synchronise le libellé externe sans émettre de sélection", async () => {
    const wrapper = renderInput(() => Promise.resolve([]));
    for (const label of ["A", "B", undefined]) {
      await wrapper.setProps({ defaultValue: label });
      expect(wrapper.find(".fr-tag--dismiss").exists()).toBe(Boolean(label));
      if (label) expect(wrapper.get(".fr-tag--dismiss").text()).toBe(label);
      expect(wrapper.emitted("update:selectedValue")).toBeUndefined();
    }
    wrapper.unmount();
  });

  it("retire la sélection avec le vrai tag DSFR, annonce le retrait et rend le focus à la recherche", async () => {
    vi.useFakeTimers();
    const wrapper = mount(SuggestionsInput, {
      attachTo: document.body,
      props: { label: "Application", placeholder: "Rechercher", searchData: [{ id: "a", label: "Application Alpha" }] },
      global: { components: { DsfrTag }, stubs: { DsfrTooltip: true } },
    });
    try {
      const input = wrapper.get("input");
      await input.setValue("app");
      await vi.advanceTimersByTimeAsync(300);
      const option = wrapper.get('[role="option"]').element;
      if (!(option instanceof HTMLElement)) throw new Error("Suggestion HTML absente.");
      option.scrollIntoView = vi.fn();
      await input.trigger("keydown", { key: "ArrowDown" });
      await input.trigger("keydown", { key: "Enter" });
      await wrapper.get("button.fr-tag").trigger("click");
      await nextTick();
      expect(wrapper.find("button.fr-tag").exists()).toBe(false);
      expect(wrapper.emitted("update:selectedValue")?.at(-1)).toEqual([undefined]);
      expect(document.activeElement).toBe(input.element);
      expect(wrapper.get("output").text()).toBe("Sélection retirée : Application Alpha.");
      await input.setValue("nouvelle recherche");
      expect(wrapper.get("output").text()).not.toContain("retirée");
    } finally {
      wrapper.unmount();
    }
  });

  it("réactive les filtres du parent après une réinitialisation du champ pendant une requête", async () => {
    vi.useFakeTimers();
    const componentKey = ref(0);
    const parentIsLoading = ref(false);
    let resolve!: (value: { id: string; label: string }[]) => void;
    const search = vi.fn(
      () =>
        new Promise<{ id: string; label: string }[]>((res) => {
          resolve = res;
        }),
    );
    const parent = defineComponent({
      setup: () => () =>
        h("div", [
          h(SuggestionsInput, {
            key: componentKey.value,
            label: "Application",
            placeholder: "Rechercher",
            searchDataFunction: search,
            "onUpdate:isLoading": (value: boolean) => {
              parentIsLoading.value = value;
            },
          }),
          h("select", { disabled: parentIsLoading.value }),
        ]),
    });
    const wrapper = mount(parent, { global: { stubs: { DsfrInput: inputStub, DsfrTag: true, DsfrTooltip: true } } });

    await wrapper.get("input").setValue("application");
    await vi.advanceTimersByTimeAsync(300);
    expect(wrapper.get("select").element.disabled).toBe(true);

    componentKey.value++;
    await nextTick();
    expect(wrapper.get("select").element.disabled).toBe(false);
    resolve([{ id: "old", label: "Ancienne réponse" }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(wrapper.get("select").element.disabled).toBe(false);
    expect(wrapper.find('[data-testid="suggestions-list"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it("respecte les 300 ms et n'affiche pas une réponse dépassée avant la prochaine recherche", async () => {
    vi.useFakeTimers();
    let resolve!: (value: { id: string; label: string }[]) => void;
    const search = vi.fn(
      () =>
        new Promise<{ id: string; label: string }[]>((res) => {
          resolve = res;
        }),
    );
    const wrapper = renderInput(search);

    await wrapper.get("input").setValue("app");
    await vi.advanceTimersByTimeAsync(299);
    expect(search).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(wrapper.find('[data-testid="suggestions-loading"]').exists()).toBe(true);

    await wrapper.get("input").setValue("ap");
    resolve([{ id: "old", label: "Ancienne réponse" }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(wrapper.find('[data-testid="suggestions-list"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="suggestions-loading"]').exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(search).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it("affiche l'erreur, permet de réessayer puis efface les suggestions après sélection", async () => {
    vi.useFakeTimers();
    const selected = { id: "app-1", label: "Application trouvée" };
    const search = vi.fn().mockRejectedValueOnce(new Error("indisponible")).mockResolvedValueOnce([selected]);
    const wrapper = renderInput(search);
    await wrapper.get("input").setValue("premier");
    await vi.advanceTimersByTimeAsync(300);
    expect(wrapper.get('[role="alert"]').text()).toBe("Erreur lors de la recherche.");

    await wrapper.get("input").setValue("second");
    expect(wrapper.get('[role="alert"]').text()).toBe("");
    await vi.advanceTimersByTimeAsync(300);
    await wrapper.get('[data-testid="suggestion-item-app-1"]').trigger("click");
    await nextTick();
    expect(wrapper.emitted("update:selectedValue")).toEqual([[selected]]);
    expect(wrapper.find('[data-testid="suggestions-list"]').exists()).toBe(false);
    expect(wrapper.get("input").element.value).toBe("");
    await vi.advanceTimersByTimeAsync(300);
    expect(search).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it("permet de sélectionner au clavier et garde un descendant actif existant", async () => {
    vi.useFakeTimers();
    const items = [
      { id: "a", label: "Alpha" },
      { id: "b", label: "Beta" },
    ];
    const wrapper = renderInput(() => Promise.resolve(items));
    const input = wrapper.get("input");
    await input.setValue("app");
    await vi.advanceTimersByTimeAsync(300);
    await input.trigger("keydown", { key: "ArrowUp" });
    const selected = wrapper.get('[role="option"][aria-selected="true"]');
    expect(selected.text()).toBe("Beta");
    expect(input.attributes("aria-activedescendant")).toBe(selected.attributes("id"));
    await input.trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("update:selectedValue")).toEqual([[items[1]]]);
    expect(input.attributes("aria-expanded")).toBe("false");
    expect(input.attributes("aria-activedescendant")).toBeUndefined();
    wrapper.unmount();
  });

  it("ferme et rouvre les suggestions avec Échap et les flèches, sans perdre la saisie", async () => {
    vi.useFakeTimers();
    const wrapper = renderInput(() => Promise.resolve([{ id: "a", label: "Alpha" }]));
    const input = wrapper.get("input");
    await input.setValue("app");
    await vi.advanceTimersByTimeAsync(300);
    await input.trigger("keydown", { key: "ArrowDown" });
    await input.trigger("keydown", { key: "Escape" });
    expect(input.element.value).toBe("app");
    expect(input.attributes("aria-expanded")).toBe("false");
    expect(input.attributes("aria-activedescendant")).toBeUndefined();
    await input.trigger("keydown", { key: "ArrowDown" });
    expect(input.attributes("aria-expanded")).toBe("true");
    expect(wrapper.get('[role="option"][aria-selected="true"]').text()).toBe("Alpha");
    wrapper.unmount();
  });
});

it("annonce une recherche sans source et accepte une réinitialisation sans libellé", async () => {
  vi.useFakeTimers();
  const wrapper = mount(SuggestionsInput, {
    props: { label: "Recherche", placeholder: "Nom" },
    slots: {
      "application-label": '<template #application-label="{ clearSelection }"><button @click="clearSelection()">Vider</button></template>',
    },
  });
  const input = wrapper.get("input");
  await input.trigger("keydown", { key: "ArrowDown" });
  expect(input.attributes("aria-expanded")).toBe("false");
  await input.setValue("vide");
  await vi.advanceTimersByTimeAsync(300);
  expect(wrapper.get("output").text()).toBe("Aucun résultat.");
  await wrapper.get("button").trigger("click");
  expect(wrapper.get("output").text()).toBe("");
  expect(wrapper.emitted("update:selectedValue")).toEqual([[undefined]]);
  wrapper.unmount();
});

it("ne sélectionne pas sans surbrillance, boucle en fin de liste et masque les choix au flou", async () => {
  vi.useFakeTimers();
  const wrapper = renderInput(async () => [
    { id: "a", label: "Alpha" },
    { id: "b", label: "Beta" },
  ]);
  const input = wrapper.get("input");
  await input.setValue("app");
  await vi.advanceTimersByTimeAsync(300);
  for (const key of ["Tab", "Enter"]) await input.trigger("keydown", { key });
  expect(wrapper.emitted("update:selectedValue")).toBeUndefined();
  for (const label of ["Alpha", "Beta", "Alpha"]) {
    await input.trigger("keydown", { key: "ArrowDown" });
    expect(wrapper.get('[aria-selected="true"]').text()).toBe(label);
  }
  await wrapper.get('[aria-selected="true"]').trigger("mousedown");
  await input.trigger("blur");
  expect(input.attributes("aria-expanded")).toBe("false");
  wrapper.unmount();
});
