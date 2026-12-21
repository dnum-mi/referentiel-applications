import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import { within } from "@testing-library/vue";
import AccessibleAutocomplete from "./AccessibleAutocomplete.vue";

function renderAutocomplete(search: (query: string) => Promise<string[]>) {
  return mount(AccessibleAutocomplete<string>, {
    props: { id: "app", search, displayLabel: (item: string) => item },
  });
}

afterEach(() => vi.useRealTimers());

describe("AccessibleAutocomplete", () => {
  it("restaure la recherche appliquée sans demander de suggestions avant une nouvelle saisie", async () => {
    vi.useFakeTimers();
    const search = vi.fn(async () => ["Navettes"]);
    const wrapper = renderAutocomplete(search);
    const input = wrapper.get("input");
    await input.setValue("brouillon");
    await wrapper.setProps({ submittedValue: "navettes" });
    await vi.advanceTimersByTimeAsync(300);
    expect(input.element.value).toBe("navettes");
    expect(input.attributes("aria-expanded")).toBe("false");
    expect(wrapper.emitted("onInputValueChange")).toBeUndefined();
    expect(search).not.toHaveBeenCalled();

    await input.setValue("navette");
    await vi.advanceTimersByTimeAsync(300);
    expect(search).toHaveBeenCalledExactlyOnceWith("navette");
    expect(wrapper.get('[role="option"]').text()).toBe("Navettes");
    wrapper.unmount();
  });

  it("ignore Échap sur le bouton d’effacement et accepte une valeur absente sans lancer de recherche", async () => {
    vi.useFakeTimers();
    const search = vi.fn(async () => ["Gestion"]);
    const wrapper = mount(AccessibleAutocomplete<string>, {
      props: { submittedValue: "gestion", search, displayLabel: (item: string) => item },
      slots: {
        input: `<template #input="{ value, updateValue }">
          <input :value="value" />
          <button type="button" @click="updateValue(undefined)">Effacer</button>
        </template>`,
      },
    });
    const button = wrapper.get("button");
    const input = wrapper.get("input");
    expect(input.element.value).toBe("gestion");
    await button.trigger("keydown", { key: "Escape" });
    expect(wrapper.emitted("close")).toBeUndefined();
    await button.trigger("click");
    expect(input.element.value).toBe("");
    await vi.advanceTimersByTimeAsync(300);
    expect(wrapper.emitted("onInputValueChange")).toEqual([[""]]);
    expect(search).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("décrit le minimum visible et conserve les aides, sans rechercher avant le seuil", async () => {
    vi.useFakeTimers();
    const search = vi.fn(() => Promise.resolve(["Alpha"]));
    const wrapper = mount(AccessibleAutocomplete<string>, {
      props: { search, displayLabel: (item: string) => item, minLength: 2, descriptionId: "tag-tooltip" },
    });
    const input = wrapper.get("input");
    const hint = wrapper.get(".fr-hint-text");
    expect(hint.text()).toBe("Saisissez au moins 2 caractères");
    expect(input.attributes("aria-describedby")?.split(" ")).toEqual([
      hint.attributes("id"),
      "tag-tooltip",
      `${input.attributes("id")}-helptext`,
    ]);
    await input.setValue("a");
    await vi.advanceTimersByTimeAsync(300);
    expect(search).not.toHaveBeenCalled();
    expect(wrapper.get("output").text()).toBe("Saisissez encore 1 caractère.");
    expect(hint.isVisible()).toBe(true);
    await input.setValue("al");
    await vi.advanceTimersByTimeAsync(300);
    expect(search).toHaveBeenCalledExactlyOnceWith("al");
    expect(wrapper.get("output").text()).toContain("1 suggestion disponible");
    wrapper.unmount();
  });

  it("présente un résultat vide comme statut sans ouvrir une liste sans option", async () => {
    vi.useFakeTimers();
    const wrapper = mount(AccessibleAutocomplete<string>, {
      props: { search: () => Promise.resolve([]), displayLabel: (item: string) => item, displayNoResult: true },
    });
    await wrapper.get("input").setValue("aucun");
    await vi.advanceTimersByTimeAsync(300);
    await flushPromises();
    expect(within(wrapper.get("div").element).getByRole("status")).toHaveTextContent("Aucun résultat");
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false);
    expect(wrapper.get("input").attributes("aria-expanded")).toBe("false");
    expect(wrapper.get("input").attributes("aria-controls")).toBeUndefined();
    await wrapper.get("input").trigger("keydown", { key: "Escape" });
    expect(within(wrapper.get("div").element).getByRole("status")).toBeEmptyDOMElement();
    expect(wrapper.emitted("close")).toBeUndefined();
  });

  it("annonce les erreurs en alerte et ferme la liste de suggestions", async () => {
    vi.useFakeTimers();
    const wrapper = renderAutocomplete(() => Promise.reject(new Error("Service indisponible")));
    await wrapper.get("input").setValue("erreur");
    await vi.advanceTimersByTimeAsync(300);
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).not.toBe("");
    expect(within(wrapper.get("div").element).getByRole("status")).toBeEmptyDOMElement();
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false);
    expect(wrapper.get("input").attributes("aria-expanded")).toBe("false");
    expect(wrapper.get("input").attributes("aria-controls")).toBeUndefined();
  });
  it("ne déclare pas la liste ouverte tant qu'elle n'est pas rendue", async () => {
    vi.useFakeTimers();
    const wrapper = renderAutocomplete(() => Promise.resolve([]));
    const input = wrapper.get("input");

    await input.setValue("ab");

    // Saisie en cours, aucune requête lancée : rien n'est affiché.
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false);
    expect(input.attributes("aria-expanded")).toBe("false");
    expect(input.attributes("aria-controls")).toBeUndefined();

    // Recherche aboutie sans résultat (et sans message « Aucun résultat ») : toujours rien.
    await vi.advanceTimersByTimeAsync(300);
    await flushPromises();
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false);
    expect(input.attributes("aria-expanded")).toBe("false");
  });

  it("pointe aria-controls vers la liste affichée", async () => {
    vi.useFakeTimers();
    const wrapper = renderAutocomplete(() => Promise.resolve(["Alpha", "Beta"]));
    const input = wrapper.get("input");

    await input.setValue("al");
    await vi.advanceTimersByTimeAsync(300);
    await flushPromises();

    const list = wrapper.get('[role="listbox"]');
    expect(input.attributes("aria-expanded")).toBe("true");
    expect(input.attributes("aria-controls")).toBe(list.attributes("id"));
  });

  it("sélectionne la dernière suggestion avec flèche haute et Entrée", async () => {
    vi.useFakeTimers();
    const wrapper = renderAutocomplete(() => Promise.resolve(["Alpha", "Beta"]));
    const input = wrapper.get("input");
    await input.setValue("al");
    await vi.advanceTimersByTimeAsync(300);
    await flushPromises();
    await input.trigger("keydown", { key: "ArrowUp" });
    expect(input.attributes("aria-activedescendant")).toBe(wrapper.get('[aria-selected="true"]').attributes("id"));
    await input.trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("onChange")).toEqual([["Beta"]]);
    expect(input.attributes("aria-expanded")).toBe("false");
    expect(input.attributes("aria-activedescendant")).toBeUndefined();
  });

  it("réserve le premier Échap aux suggestions puis transmet la fermeture du dialogue", async () => {
    vi.useFakeTimers();
    const wrapper = renderAutocomplete(() => Promise.resolve(["Alpha"]));
    const input = wrapper.get("input");
    await input.setValue("al");
    await vi.advanceTimersByTimeAsync(300);
    await flushPromises();
    await input.trigger("keydown", { key: "Escape" });
    expect(input.attributes("aria-expanded")).toBe("false");
    expect(input.element.value).toBe("al");
    expect(wrapper.emitted("close")).toBeUndefined();
    await input.trigger("keydown", { key: "Escape" });
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("attribue des identifiants distincts à deux champs sans id explicite", () => {
    const props = { search: () => Promise.resolve([]), displayLabel: (item: string) => item };
    const parent = defineComponent({
      setup: () => () => h("div", [h(AccessibleAutocomplete<string>, props), h(AccessibleAutocomplete<string>, props)]),
    });
    const wrapper = mount(parent);
    const inputs = wrapper.findAll("input");
    expect(inputs[0].attributes("id")).not.toBe(inputs[1].attributes("id"));
    for (const input of inputs) {
      expect(wrapper.find(`[id="${input.attributes("aria-describedby")}"]`).exists()).toBe(true);
    }
    wrapper.unmount();
  });
});

it("associe la limite de caractères au champ et permet au parent de le vider et de le cibler", async () => {
  vi.useFakeTimers();
  const wrapper = mount(AccessibleAutocomplete<string>, {
    attachTo: document.body,
    props: { id: "choix", minLength: 3, maxLength: 8, search: async () => ["Alpha"], displayLabel: (text: string) => text },
  });
  try {
    const input = wrapper.get("input");
    const api = wrapper.vm as unknown as { clear(): void; focus(): void };
    api.focus();
    expect(document.activeElement).toBe(input.element);
    expect(input.attributes("aria-describedby")).toContain("choix-maxlength-hint");
    expect(wrapper.get("#choix-maxlength-hint").text()).toBe("8 caractères maximum");
    await input.setValue("A");
    expect(wrapper.get("output").text()).toContain("2 caractères");
    await input.setValue("Alp");
    await vi.advanceTimersByTimeAsync(300);
    expect(wrapper.get('[role="option"]').text()).toBe("Alpha");
    await input.trigger("blur");
    expect(input.attributes("aria-expanded")).toBe("false");
    api.clear();
    await flushPromises();
    expect(input.element.value).toBe("");
    expect(wrapper.emitted("onChange")).toBeUndefined();
  } finally {
    wrapper.unmount();
  }
});

it("ignore les flèches sans choix puis parcourt la liste dans les deux sens avant le clic", async () => {
  vi.useFakeTimers();
  const wrapper = renderAutocomplete(async () => ["Alpha", "Beta"]);
  const input = wrapper.get("input");
  for (const key of ["ArrowDown", "ArrowUp", "Enter"]) await input.trigger("keydown", { key });
  expect(input.attributes("aria-expanded")).toBe("false");
  await input.setValue("a");
  await vi.advanceTimersByTimeAsync(300);
  await input.trigger("keydown", { key: "Enter" });
  expect(wrapper.emitted("onChange")).toBeUndefined();
  for (const [key, label] of [
    ["ArrowDown", "Alpha"],
    ["ArrowUp", "Beta"],
    ["ArrowDown", "Alpha"],
  ]) {
    await input.trigger("keydown", { key });
    expect(wrapper.get('[aria-selected="true"]').text()).toBe(label);
  }
  const option = wrapper.get('[aria-selected="true"]');
  await option.trigger("mousedown");
  await option.trigger("click");
  expect(wrapper.emitted("onChange")).toEqual([["Alpha"]]);
  wrapper.unmount();
});

it("ferme la liste quand le clic vient de l'extérieur", async () => {
  vi.useFakeTimers();
  const wrapper = renderAutocomplete(async () => ["Alpha"]);
  const input = wrapper.get("input");
  await input.setValue("a");
  await vi.advanceTimersByTimeAsync(300);
  expect(input.attributes("aria-expanded")).toBe("true");
  document.body.click();
  await flushPromises();
  expect(input.attributes("aria-expanded")).toBe("false");
  wrapper.unmount();
});
