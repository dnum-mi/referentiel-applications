import { enableAutoUnmount, mount } from "@vue/test-utils";
import MarkdownEditor from "./MarkdownEditor.vue";
import { defineComponent, h, ref } from "vue";

enableAutoUnmount(afterEach);

describe("MarkdownEditor — erreurs et focus", () => {
  it("rend le focus et conserve la sélection du texte après sa mise en gras", async () => {
    const value = ref("Alpha");
    const host = defineComponent({
      setup: () => () =>
        h(MarkdownEditor, {
          modelValue: value.value,
          disabled: false,
          "onUpdate:modelValue": (next: string) => {
            value.value = next;
          },
        }),
    });
    const wrapper = mount(host, { attachTo: document.body, global: { directives: { "use-mermaid": () => {} } } });
    const textarea = wrapper.get("textarea").element;
    textarea.focus();
    textarea.setSelectionRange(0, 5);
    const bold = wrapper.get<HTMLButtonElement>('[data-testid="markdown-toolbar-0"]');
    bold.element.focus();
    await bold.trigger("click");
    expect(value.value).toBe("**Alpha**");
    expect(textarea).toHaveFocus();
    expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe("Alpha");
  });

  it.each([false, true])("conserve la navigation Tab avec plusieurs lignes sélectionnées (Maj : %s)", async (shiftKey) => {
    const value = "Première ligne\nDeuxième ligne";
    const wrapper = mount(MarkdownEditor, {
      props: { modelValue: value, disabled: false },
      global: { directives: { "use-mermaid": () => {} } },
    });
    const textarea = wrapper.get("textarea").element;
    textarea.setSelectionRange(0, value.length);
    const event = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
    textarea.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(textarea.value).toBe(value);
    expect(wrapper.emitted("update:modelValue")).toBeUndefined();
  });
  it("annonce le mode choisi et conserve les noms des commandes en lecture seule", async () => {
    const wrapper = mount(MarkdownEditor, {
      props: { modelValue: "Texte", disabled: false },
      global: { directives: { "use-mermaid": () => {} } },
    });
    const edit = wrapper.get('[data-testid="markdown-tab-edit"]');
    const preview = wrapper.get('[data-testid="markdown-tab-preview"]');
    expect(edit.element).toHaveAttribute("aria-pressed", "true");
    expect(preview.element).toHaveAttribute("aria-pressed", "false");
    expect(wrapper.find(`#${edit.attributes("aria-controls")}`).exists()).toBe(true);
    await preview.trigger("click");
    expect(edit.element).toHaveAttribute("aria-pressed", "false");
    expect(preview.element).toHaveAttribute("aria-pressed", "true");

    await wrapper.setProps({ disabled: true });
    for (const command of wrapper.findAll('[data-testid^="markdown-toolbar-"]')) {
      expect(command.element).toHaveAccessibleName();
      expect(command.element).toBeDisabled();
      await command.trigger("click");
    }
    expect(wrapper.emitted("update:modelValue")).toBeUndefined();
  });

  it("applique la description et l'état invalide au textarea, puis les retire", async () => {
    const wrapper = mount(MarkdownEditor, {
      props: { modelValue: "Texte", disabled: false, ariaLabel: "Description", describedby: "description-error", invalid: true },
      global: { directives: { "use-mermaid": () => {} } },
    });
    const textarea = wrapper.get("textarea");
    expect(textarea.element).toHaveAttribute("aria-label", "Description");
    expect(textarea.element).toHaveAttribute("aria-describedby", "description-error");
    expect(textarea.element).toHaveAttribute("aria-invalid", "true");

    await wrapper.setProps({ describedby: undefined, invalid: false });
    expect(textarea.element).not.toHaveAttribute("aria-describedby");
    expect(textarea.element).not.toHaveAttribute("aria-invalid");
  });

  it("expose un focus qui rouvre l'édition sans perdre la saisie", async () => {
    const wrapper = mount(MarkdownEditor, {
      attachTo: document.body,
      props: { modelValue: "Texte initial", disabled: false },
      global: { directives: { "use-mermaid": () => {} } },
    });
    await wrapper.get("textarea").setValue("Texte en cours");
    await wrapper.get('[data-testid="markdown-tab-preview"]').trigger("click");
    expect(wrapper.find("textarea").exists()).toBe(false);
    await wrapper.vm.focus();
    expect(wrapper.get("textarea").element).toHaveValue("Texte en cours");
    expect(wrapper.get("textarea").element).toHaveFocus();
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual(["Texte en cours"]);
  });
});

describe("MarkdownEditor — raccourcis et sélection", () => {
  function editor(text: string, disabled = false) {
    return mount(MarkdownEditor, {
      attachTo: document.body,
      props: { modelValue: text, disabled, required: true, invalid: true, title: "Description" },
      global: { directives: { "use-mermaid": () => {} } },
    });
  }
  it.each(
    ["**a**", "*a*", "#a", "- a", "1. a", "\n```\na\n```\n", "> a", "[texte du lien]a(https://example.com)", "\n| Colonne 1 |"].map(
      (expected, index) => ({ expected, index }),
    ),
  )("applique la commande $index", async ({ expected, index }) => {
    const w = editor("a");
    w.get("textarea").element.setSelectionRange(0, 1);
    await w.get('[data-testid="markdown-toolbar-' + index + '"]').trigger("click");
    expect(w.get("textarea").element.value).toContain(expected);
    expect(w.emitted("update:modelValue")).toHaveLength(1);
  });
  it.each([
    ["- un", "\n- "],
    ["  * deux", "\n  - "],
    ["4. quatre", "\n5. "],
    ["  9. neuf", "\n  10. "],
    ["  -", "\n  "],
    ["texte", ""],
  ])("continue la liste uniquement sur Entrée pour %j", async (text, suffix) => {
    const w = editor(text);
    const area = w.get("textarea");
    area.element.setSelectionRange(text.length, text.length);
    await area.trigger("keydown", { key: "a" });
    expect(w.emitted("update:modelValue")).toBeUndefined();
    await area.trigger("keydown", { key: "Enter" });
    expect(area.element.value).toBe(text + suffix);
  });
  it("revient depuis l’aperçu au texte externe sans le modifier", async () => {
    const w = editor("Avant");
    await w.get('[data-testid="markdown-tab-preview"]').trigger("click");
    await w.setProps({ modelValue: "Après" });
    for (const index of [0, 2, 8]) await w.get('[data-testid="markdown-toolbar-' + index + '"]').trigger("click");
    expect(w.emitted("update:modelValue")).toBeUndefined();
    await w.vm.focus();
    expect(w.get("textarea").element).toHaveFocus();
    expect(w.get("textarea").element.value).toBe("Après");
  });
});
