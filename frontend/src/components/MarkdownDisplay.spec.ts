import { mount } from "@vue/test-utils";
import MarkdownDisplay from "./MarkdownDisplay.vue";
it("affiche un contenu facultatif puis rend le Markdown de la fiche", async () => {
  const w = mount(MarkdownDisplay, { props: { content: undefined }, global: { directives: { "use-mermaid": () => {} } } });
  expect(w.text()).toBe("");
  await w.setProps({ content: "**Titre**" });
  expect(w.get("strong").text()).toBe("Titre");
  w.unmount();
});
