import { enableAutoUnmount, mount } from "@vue/test-utils";
import { useMermaid, vUseMermaid } from "./use-mermaid";

const { initialize, render } = vi.hoisted(() => ({ initialize: vi.fn(), render: vi.fn() }));
vi.mock("mermaid", () => ({ default: { initialize, render, mermaidAPI: { getConfig: () => ({}) } } }));

enableAutoUnmount(afterEach);
afterEach(() => vi.restoreAllMocks());

function renderBlock() {
  return mount({
    directives: { useMermaid: vUseMermaid },
    template: '<div v-use-mermaid><code class="language-mermaid"></code></div>',
  });
}

it("nomme aussi un diagramme dépourvu de texte dans un bloc sans préformatage", async () => {
  mount({
    directives: { useMermaid: vUseMermaid },
    template: '<div v-use-mermaid><code class="language-js">a + b</code></div>',
  });
  await vi.dynamicImportSettled();
  expect(initialize).not.toHaveBeenCalled();
  render.mockResolvedValueOnce({ svg: "<svg></svg>" });
  const block = renderBlock();
  await vi.dynamicImportSettled();
  expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ secure: ["htmlLabels"] }));
  expect(render).toHaveBeenCalledWith(expect.any(String), "");
  expect(block.get("svg title").text()).toBe("Diagramme Mermaid");
  expect(block.find("code").exists()).toBe(false);
});

it("ignore un rendu tardif si le bloc a été remplacé", async () => {
  render.mockResolvedValueOnce({ svg: "<svg></svg>" });
  const block = renderBlock();
  block.element.replaceChildren("Nouveau contenu");
  await vi.dynamicImportSettled();
  expect(block.text()).toBe("Nouveau contenu");
  expect(block.find("svg").exists()).toBe(false);
});

it("laisse le code original si le rendu de la directive échoue", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  render.mockRejectedValueOnce(new Error("syntaxe"));
  const block = renderBlock();
  await vi.dynamicImportSettled();
  expect(log).toHaveBeenCalledWith("Mermaid rendering error:", expect.any(Error));
  expect(block.find("code").exists()).toBe(true);
});

it("signale au lecteur une sortie de diagramme vide", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  render.mockResolvedValueOnce({ svg: "" });
  const host = document.createElement("section");
  await useMermaid().renderDiagram(host, "essai");
  expect(host.querySelector(".mermaid-error")?.textContent).toContain("SVG valide");
});
